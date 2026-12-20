import * as THREE from 'three';
import { HeroConfig, HeroId } from '../game/types/HeroTypes';
import { Team } from '../game/types/Team';

export interface BuiltHeroRig {
  rigGroup: THREE.Group;
  upperBodyGroup: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  backOrnament: THREE.Object3D | null;
  torsoMat: THREE.MeshStandardMaterial;
  baseBodyHex: number;
  bodyScale: number;
  headTopY: number;
}

type BodyArchetype = 'female_slim' | 'male_athletic' | 'male_stocky' | 'tank_knight' | 'tank_mech';

interface ArchetypeMetrics {
  chestTopR: number;
  chestBotR: number;
  chestH: number;
  chestScaleZ: number;
  waistR: number;
  hipR: number;
  shoulderX: number;
  shoulderY: number;
  hipX: number;
  hipY: number;
  legLen: number;
  legTopR: number;
  legBotR: number;
  armLen: number;
  armTopR: number;
  armBotR: number;
  headR: number;
  headY: number;
  bodyScale: number;
}

const ARCHETYPES: Record<BodyArchetype, ArchetypeMetrics> = {
  female_slim: {
    chestTopR: 0.23,
    chestBotR: 0.165,
    chestH: 0.44,
    chestScaleZ: 0.72,
    waistR: 0.16,
    hipR: 0.235,
    shoulderX: 0.30,
    shoulderY: 1.41,
    hipX: 0.135,
    hipY: 0.84,
    legLen: 0.82,
    legTopR: 0.095,
    legBotR: 0.068,
    armLen: 0.56,
    armTopR: 0.068,
    armBotR: 0.052,
    headR: 0.185,
    headY: 1.67,
    bodyScale: 0.96,
  },
  male_athletic: {
    chestTopR: 0.31,
    chestBotR: 0.22,
    chestH: 0.48,
    chestScaleZ: 0.72,
    waistR: 0.215,
    hipR: 0.235,
    shoulderX: 0.38,
    shoulderY: 1.46,
    hipX: 0.155,
    hipY: 0.84,
    legLen: 0.82,
    legTopR: 0.115,
    legBotR: 0.082,
    armLen: 0.60,
    armTopR: 0.088,
    armBotR: 0.068,
    headR: 0.195,
    headY: 1.74,
    bodyScale: 1.0,
  },
  male_stocky: {
    chestTopR: 0.35,
    chestBotR: 0.26,
    chestH: 0.50,
    chestScaleZ: 0.78,
    waistR: 0.255,
    hipR: 0.27,
    shoulderX: 0.42,
    shoulderY: 1.47,
    hipX: 0.17,
    hipY: 0.82,
    legLen: 0.80,
    legTopR: 0.128,
    legBotR: 0.092,
    armLen: 0.60,
    armTopR: 0.10,
    armBotR: 0.078,
    headR: 0.20,
    headY: 1.75,
    bodyScale: 1.06,
  },
  tank_knight: {
    chestTopR: 0.44,
    chestBotR: 0.32,
    chestH: 0.58,
    chestScaleZ: 0.82,
    waistR: 0.31,
    hipR: 0.34,
    shoulderX: 0.54,
    shoulderY: 1.60,
    hipX: 0.21,
    hipY: 0.88,
    legLen: 0.86,
    legTopR: 0.155,
    legBotR: 0.125,
    armLen: 0.68,
    armTopR: 0.128,
    armBotR: 0.105,
    headR: 0.22,
    headY: 1.94,
    bodyScale: 1.24,
  },
  tank_mech: {
    chestTopR: 0.50,
    chestBotR: 0.36,
    chestH: 0.62,
    chestScaleZ: 0.86,
    waistR: 0.34,
    hipR: 0.38,
    shoulderX: 0.60,
    shoulderY: 1.66,
    hipX: 0.24,
    hipY: 0.90,
    legLen: 0.88,
    legTopR: 0.175,
    legBotR: 0.145,
    armLen: 0.72,
    armTopR: 0.145,
    armBotR: 0.128,
    headR: 0.22,
    headY: 1.98,
    bodyScale: 1.32,
  },
};

function getArchetype(heroId: HeroId): BodyArchetype {
  switch (heroId) {
    case 'starwhisper':
    case 'frostfang':
    case 'dawnlight':
    case 'pulse':
      return 'female_slim';
    case 'blaze':
      return 'male_stocky';
    case 'ironwall':
      return 'tank_knight';
    case 'titan':
      return 'tank_mech';
    case 'hawkeye':
    case 'volt':
    case 'shadowblade':
    default:
      return 'male_athletic';
  }
}

function stdMat(
  color: number,
  roughness = 0.45,
  metalness = 0.2,
  emissive = 0x000000,
  emissiveIntensity = 0
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
}

function addCastShadow(obj: THREE.Object3D): void {
  obj.traverse((c) => {
    if (c instanceof THREE.Mesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
}

/**
 * 建構精緻風格化 3D 英雄角色模型（差異化性別體型、立體頭型與眼神、專屬髮型頭飾、多層服飾、金屬質感武器）
 * 所有角色面向 -Z，背後飾品掛於 +Z，自動同步應用於實戰、大廳肖像與英雄圖鑑展示台！
 */
export function buildHeroCharacterRig(
  heroId: HeroId,
  team: Team,
  config: HeroConfig
): BuiltHeroRig {
  const rigGroup = new THREE.Group();
  const upperBodyGroup = new THREE.Group();
  rigGroup.add(upperBodyGroup);

  const archKey = getArchetype(heroId);
  const m = ARCHETYPES[archKey];
  const isFemale = archKey === 'female_slim';
  const isBlue = team === 'blue';
  const teamHex = isBlue ? 0x2563eb : 0xdc2626;
  const teamBright = isBlue ? 0x38bdf8 : 0xfb7185;
  const accent = config.accentHex;

  // 各英雄專屬高辨識度主布料／主裝甲色盤
  const heroPrimaryHex: Record<HeroId, number> = {
    hawkeye: 0x1e3a5f,     // 荒野深海軍藍背心＋米白披肩
    blaze: 0x27272a,       // 炭黑防爆背心＋烈焰橘飾條
    ironwall: 0x64748b,    // 聖殿銀鋼裝甲＋皇家藍紅肩甲
    titan: 0x334155,       // 玄武岩深灰機甲＋翡翠青晶
    starwhisper: 0x4c1d95, // 午夜星紫魔女禮服＋星辰金
    volt: 0x172554,        // 賽博電藍夾克＋銀白袖
    shadowblade: 0x18181b, // 消光暗夜忍甲＋緋紅雙刃
    frostfang: 0x155e75,   // 寒冰深青雪地短大衣＋雪白毛領
    dawnlight: 0xf8fafc,   // 純白聖光女武神袍＋聖金邊
    pulse: 0x18181b,       // 街頭潮黑短外套＋霓虹翠綠
  };

  const baseBodyHex = heroPrimaryHex[heroId];
  const torsoMat = stdMat(baseBodyHex, 0.44, heroId === 'ironwall' || heroId === 'titan' ? 0.62 : 0.22);
  const metalMat = stdMat(0x94a3b8, 0.28, 0.78);
  const darkMetalMat = stdMat(0x1e293b, 0.36, 0.62);
  const goldMat = stdMat(0xf59e0b, 0.26, 0.82, 0xb45309, 0.18);
  const leatherMat = stdMat(0x5c3a21, 0.74, 0.08);
  const whiteMat = stdMat(0xf1f5f9, 0.5, 0.12);
  const skinMat = stdMat(
    heroId === 'frostfang' ? 0xf1ece9 : heroId === 'hawkeye' ? 0xe0ac82 : 0xf4ccb0,
    0.58,
    0.04
  );
  const teamMat = stdMat(teamHex, 0.34, 0.35, teamHex, 0.48);
  const teamGlowMat = stdMat(teamBright, 0.2, 0.2, teamBright, 1.1);
  const accentGlowMat = stdMat(accent, 0.2, 0.25, accent, 1.5);

  // ============== 1. 差異化立體軀幹、腰線、臀部與陣營肩帶 ==============
  const chestGeo = new THREE.CylinderGeometry(m.chestTopR, m.chestBotR, m.chestH, 10);
  const chestMesh = new THREE.Mesh(chestGeo, torsoMat);
  chestMesh.scale.set(1.0, 1.0, m.chestScaleZ);
  chestMesh.position.y = m.hipY + 0.18 + m.chestH * 0.5;
  upperBodyGroup.add(chestMesh);

  // 骨盆／腰帶結構
  const pelvisGeo = new THREE.CylinderGeometry(m.waistR, m.hipR, 0.22, 10);
  const pelvisMesh = new THREE.Mesh(pelvisGeo, isFemale ? torsoMat : darkMetalMat);
  pelvisMesh.scale.set(1.0, 1.0, m.chestScaleZ * 1.04);
  pelvisMesh.position.y = m.hipY + 0.08;
  upperBodyGroup.add(pelvisMesh);

  // 腰帶與陣營能量扣環（一眼辨識藍／紅隊又不破壞時裝配色）
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(m.waistR * 1.08, m.waistR * 1.12, 0.075, 12),
    heroId === 'hawkeye' || heroId === 'blaze' ? leatherMat : darkMetalMat
  );
  belt.scale.set(1.0, 1.0, m.chestScaleZ * 1.06);
  belt.position.y = m.hipY + 0.18;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.06), teamGlowMat);
  buckle.position.set(0, m.hipY + 0.18, -m.waistR * m.chestScaleZ * 1.08);
  upperBodyGroup.add(belt, buckle);

  // 高領／胸前陣營徽章條
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(m.headR * 0.62, 0.032, 8, 16),
    teamMat
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = m.shoulderY + 0.06;
  upperBodyGroup.add(collar);

  // 頸部（非機甲）
  if (archKey !== 'tank_mech') {
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(m.headR * 0.36, m.headR * 0.42, 0.12, 10),
      heroId === 'ironwall' || heroId === 'shadowblade' ? darkMetalMat : skinMat
    );
    neck.position.y = m.headY - m.headR * 0.98;
    upperBodyGroup.add(neck);
  }

  // ============== 2. 圓潤立體頭型與生動臉部／眼神 ==============
  const headGroup = new THREE.Group();
  headGroup.position.y = m.headY;
  upperBodyGroup.add(headGroup);

  const isHelmeted = heroId === 'ironwall' || heroId === 'titan' || heroId === 'shadowblade';
  const headBaseMat =
    heroId === 'ironwall'
      ? metalMat
      : heroId === 'titan'
        ? torsoMat
        : heroId === 'shadowblade'
          ? darkMetalMat
          : skinMat;

  if (heroId === 'titan') {
    // 泰坦：重型多面體機甲頭顱＋獨眼發光掃描器
    const mechHead = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.34, 6), torsoMat);
    const visorBand = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.18), darkMetalMat);
    visorBand.position.set(0, 0.02, -0.15);
    const monoEye = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), accentGlowMat);
    monoEye.scale.set(1.6, 0.7, 0.7);
    monoEye.position.set(0, 0.02, -0.24);
    headGroup.add(mechHead, visorBand, monoEye);
  } else {
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(m.headR, 14, 12), headBaseMat);
    cranium.scale.set(0.93, 1.07, 0.96);
    headGroup.add(cranium);

    // 眼神／面罩表現
    if (heroId === 'ironwall') {
      // 聖殿騎士 T 字發光面甲
      const tH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.065, 0.06), accentGlowMat);
      tH.position.set(0, 0.02, -m.headR * 0.92);
      const tV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.06), accentGlowMat);
      tV.position.set(0, -0.04, -m.headR * 0.92);
      headGroup.add(tH, tV);
    } else if (heroId === 'volt') {
      // 雷鳴：酷炫環繞式高壓黃金賽博護目鏡
      const shades = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.14), accentGlowMat);
      shades.position.set(0, 0.02, -m.headR * 0.72);
      headGroup.add(shades);
    } else {
      // 雙眼高光（女性雙眼更明亮優雅、男性銳利有神）
      const eyeColor =
        heroId === 'starwhisper'
          ? 0xf0abfc
          : heroId === 'frostfang'
            ? 0x67e8f9
            : heroId === 'dawnlight'
              ? 0xfde047
              : heroId === 'pulse'
                ? 0x4ade80
                : heroId === 'shadowblade'
                  ? 0xf43f5e
                  : 0x38bdf8;
      const eyeMat = stdMat(eyeColor, 0.15, 0.1, eyeColor, 1.35);
      const eyeW = isFemale ? 0.056 : 0.05;
      const eyeH = isFemale ? 0.04 : 0.03;
      const eyeSep = m.headR * 0.36;
      const eyeZ = -m.headR * 0.89;
      const eyeL = new THREE.Mesh(new THREE.BoxGeometry(eyeW, eyeH, 0.03), eyeMat);
      eyeL.position.set(-eyeSep, 0.01, eyeZ);
      const eyeR = new THREE.Mesh(new THREE.BoxGeometry(eyeW, eyeH, 0.03), eyeMat);
      eyeR.position.set(eyeSep, 0.01, eyeZ);
      headGroup.add(eyeL, eyeR);

      // 睫毛／眉線增加臉部精緻神情
      if (!isHelmeted) {
        const browMat = stdMat(0x1e1b18, 0.8, 0);
        const browL = new THREE.Mesh(new THREE.BoxGeometry(eyeW * 1.15, 0.014, 0.03), browMat);
        browL.position.set(-eyeSep, 0.044, eyeZ - 0.005);
        const browR = new THREE.Mesh(new THREE.BoxGeometry(eyeW * 1.15, 0.014, 0.03), browMat);
        browR.position.set(eyeSep, 0.044, eyeZ - 0.005);
        headGroup.add(browL, browR);
      }
    }
  }

  // ============== 3. 分段立體雙腿（大腿＋膝甲＋小腿＋造型戰靴） ==============
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * m.hipX, m.hipY, 0);

    const pantMat =
      heroId === 'starwhisper' || heroId === 'dawnlight'
        ? whiteMat
        : heroId === 'titan' || heroId === 'ironwall'
          ? torsoMat
          : darkMetalMat;
    const bootMat =
      heroId === 'hawkeye'
        ? leatherMat
        : heroId === 'dawnlight'
          ? goldMat
          : heroId === 'pulse'
            ? stdMat(0x18181b, 0.4, 0.3)
            : darkMetalMat;

    const thighLen = m.legLen * 0.5;
    const shinLen = m.legLen * 0.5;
    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(m.legTopR, m.legTopR * 0.84, thighLen, 10),
      pantMat
    );
    thigh.position.y = -thighLen * 0.5;

    const knee = new THREE.Mesh(
      new THREE.SphereGeometry(m.legTopR * 0.86, 8, 8),
      heroId === 'ironwall' || heroId === 'titan' ? metalMat : teamMat
    );
    knee.position.set(0, -thighLen, -m.legTopR * 0.18);

    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(m.legTopR * 0.82, m.legBotR, shinLen, 10),
      bootMat
    );
    shin.position.y = -thighLen - shinLen * 0.5;

    const foot = new THREE.Mesh(
      new THREE.BoxGeometry(m.legBotR * 2.1, 0.1, m.legBotR * 3.1),
      bootMat
    );
    foot.position.set(0, -m.legLen + 0.05, -m.legBotR * 0.55);

    pivot.add(thigh, knee, shin, foot);

    // 律動女 DJ 專屬：腳底發光霓虹磁浮滑輪鞋！
    if (heroId === 'pulse') {
      const wheelMat = accentGlowMat;
      const wFront = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.09, 10), wheelMat);
      wFront.rotation.z = Math.PI / 2;
      wFront.position.set(0, -m.legLen + 0.01, -0.1);
      const wBack = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.09, 10), wheelMat);
      wBack.rotation.z = Math.PI / 2;
      wBack.position.set(0, -m.legLen + 0.01, 0.06);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.1, 10), accentGlowMat);
      cuff.position.y = -thighLen - 0.14;
      pivot.add(wFront, wBack, cuff);
    }

    return pivot;
  };

  const leftLegPivot = buildLeg(-1);
  const rightLegPivot = buildLeg(1);
  rigGroup.add(leftLegPivot, rightLegPivot);

  // ============== 4. 分段立體雙臂（肩球＋上臂袖＋前臂護腕＋拳手） ==============
  const buildArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * m.shoulderX, m.shoulderY, 0);

    const sleeveMat =
      heroId === 'volt'
        ? metalMat
        : heroId === 'dawnlight'
          ? whiteMat
          : heroId === 'pulse' && side === -1
            ? accentGlowMat
            : torsoMat;
    const gloveMat =
      heroId === 'hawkeye' || heroId === 'blaze'
        ? leatherMat
        : heroId === 'dawnlight'
          ? goldMat
          : darkMetalMat;

    const shoulderBall = new THREE.Mesh(
      new THREE.SphereGeometry(m.armTopR * 1.18, 10, 8),
      isFemale ? sleeveMat : teamMat
    );
    const upperArm = new THREE.Mesh(
      new THREE.CylinderGeometry(m.armTopR, m.armTopR * 0.86, m.armLen * 0.48, 8),
      sleeveMat
    );
    upperArm.position.y = -m.armLen * 0.24;

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(m.armTopR * 0.84, m.armBotR, m.armLen * 0.48, 8),
      gloveMat
    );
    forearm.position.y = -m.armLen * 0.72;

    const hand = new THREE.Mesh(new THREE.SphereGeometry(m.armBotR * 1.05, 8, 8), gloveMat);
    hand.position.y = -m.armLen;

    pivot.add(shoulderBall, upperArm, forearm, hand);
    return pivot;
  };

  const leftArmPivot = buildArm(-1);
  const rightArmPivot = buildArm(1);
  upperBodyGroup.add(leftArmPivot, rightArmPivot);

  // ============== 5. 十大英雄專屬人設：髮型／頭飾、多層服飾、武器與動態背飾 ==============
  let backOrnament: THREE.Object3D | null = null;
  let headTopY = m.headY + m.headR + 0.12;

  if (heroId === 'hawkeye') {
    // --- 1. 鷹眼：瀟灑西部科技牛仔帽＋單眼瞄準鏡＋米白不對稱斗篷＋子彈帶＋銀金 6 發左輪 ---
    const hatMat = stdMat(0x3f2e22, 0.72, 0.08);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.45, 0.03, 18), hatMat);
    brim.scale.set(1.0, 1.0, 1.16);
    brim.position.set(0, 0.14, 0.02);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.2, 14), hatMat);
    crown.position.set(0, 0.24, 0.02);
    const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.04, 14), accentGlowMat);
    hatBand.position.set(0, 0.165, 0.02);
    headGroup.add(brim, crown, hatBand);
    headTopY = m.headY + 0.38;

    // 右眼發光戰術瞄準單鏡
    const monocle = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.012, 8, 16), accentGlowMat);
    monocle.position.set(0.072, 0.015, -m.headR * 0.96);
    headGroup.add(monocle);

    // 不對稱西部戰術米白披肩（覆蓋左肩垂落至背後）
    const ponchoMat = stdMat(0xe2d8c5, 0.78, 0.05);
    const ponchoShoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.48, 0.32, 10, 1, true), ponchoMat);
    ponchoShoulder.material.side = THREE.DoubleSide;
    ponchoShoulder.position.set(-0.04, m.shoulderY - 0.06, 0.02);
    upperBodyGroup.add(ponchoShoulder);

    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.76, 0.05), ponchoMat);
    cape.geometry.translate(0, -0.38, 0);
    cape.position.set(-0.04, m.shoulderY + 0.02, 0.23);
    cape.rotation.x = -0.14;
    backOrnament = cape;
    upperBodyGroup.add(cape);

    // 斜背子彈帶＋黃銅子彈
    const bandolier = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.07, 0.44), leatherMat);
    bandolier.position.set(0, m.shoulderY - 0.22, 0);
    bandolier.rotation.z = 0.62;
    upperBodyGroup.add(bandolier);
    for (let b = -2; b <= 2; b++) {
      const bullet = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 6), goldMat);
      bullet.position.set(b * 0.07, m.shoulderY - 0.22 + b * 0.05, -0.23);
      upperBodyGroup.add(bullet);
    }

    // 精緻 6 發左輪手槍
    const rev = new THREE.Group();
    rev.position.set(0, -m.armLen + 0.04, -0.14);
    const revGrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.09), leatherMat);
    revGrip.position.set(0, -0.06, 0.06);
    revGrip.rotation.x = 0.3;
    const revFrame = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.24), metalMat);
    const revDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 10), goldMat);
    revDrum.rotation.x = Math.PI / 2;
    revDrum.position.set(0, 0.01, -0.04);
    const revBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.42, 8), metalMat);
    revBarrel.rotation.x = Math.PI / 2;
    revBarrel.position.set(0, 0.035, -0.32);
    const revSight = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.035, 0.22), accentGlowMat);
    revSight.position.set(0, 0.072, -0.32);
    rev.add(revGrip, revFrame, revDrum, revBarrel, revSight);
    rightArmPivot.add(rev);
  } else if (heroId === 'blaze') {
    // --- 2. 赤焰：爆破狂人寸頭＋額頭橘鏡防爆護目鏡＋斜背榴彈帶＋背後雙火焰燃料瓶＋雙管散彈 ---
    const hairMat = stdMat(0x2e231d, 0.85, 0.05);
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(m.headR * 1.03, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
    hairTop.position.y = 0.03;
    headGroup.add(hairTop);

    // 額頭橘色防爆護目鏡
    const goggleStrap = new THREE.Mesh(new THREE.CylinderGeometry(m.headR * 1.02, m.headR * 1.02, 0.06, 14), darkMetalMat);
    goggleStrap.position.y = 0.09;
    const lensL = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.05, 10), accentGlowMat);
    lensL.rotation.x = Math.PI / 2;
    lensL.position.set(-0.072, 0.1, -m.headR * 0.92);
    const lensR = lensL.clone();
    lensR.position.x = 0.072;
    headGroup.add(goggleStrap, lensL, lensR);

    // 胸前防爆橘黑裝甲＋3 顆圓形爆破手榴彈
    const vestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.38, 0.09), darkMetalMat);
    vestPlate.position.set(0, m.shoulderY - 0.18, -m.chestTopR * 0.72);
    const hazardBar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.1), accentGlowMat);
    hazardBar.position.set(0, m.shoulderY - 0.34, -m.chestTopR * 0.73);
    upperBodyGroup.add(vestPlate, hazardBar);
    for (let g = -1; g <= 1; g++) {
      const nade = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), stdMat(0xf97316, 0.35, 0.45));
      nade.position.set(g * 0.14, m.shoulderY - 0.16, -m.chestTopR * 0.85);
      upperBodyGroup.add(nade);
    }

    // 背後雙管高壓火焰燃料罐
    const pack = new THREE.Group();
    pack.position.set(0, m.shoulderY - 0.16, 0.30);
    const tankMat = stdMat(0xea580c, 0.32, 0.55);
    for (const sx of [-0.15, 0.15]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.54, 10), tankMat);
      tank.position.x = sx;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), darkMetalMat);
      cap.position.set(sx, 0.27, 0);
      const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.05), accentGlowMat);
      gauge.position.set(sx, 0, 0.11);
      pack.add(tank, cap, gauge);
    }
    upperBodyGroup.add(pack);

    // 雙管電漿霰彈槍
    const sg = new THREE.Group();
    sg.position.set(0, -m.armLen + 0.06, -0.24);
    const sgBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.78), darkMetalMat);
    const bL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.62, 8), metalMat);
    bL.rotation.x = Math.PI / 2;
    bL.position.set(-0.045, 0.03, -0.45);
    const bR = bL.clone();
    bR.position.x = 0.045;
    const sgGlow = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.06, 0.34), accentGlowMat);
    sgGlow.position.set(0, 0.05, -0.46);
    sg.add(sgBody, bL, bR, sgGlow);
    rightArmPivot.add(sg);
  } else if (heroId === 'ironwall') {
    // --- 3. 鐵壁：威嚴聖殿羽冠頭盔＋層次金邊巨型肩甲＋護腰甲裙＋背後推進披風＋火箭能量巨鎚 ---
    const helmCrest = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.42), goldMat);
    helmCrest.position.set(0, 0.22, 0.04);
    const plume = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.38), teamGlowMat);
    plume.position.set(0, 0.30, 0.14);
    headGroup.add(helmCrest, plume);
    headTopY = m.headY + 0.42;

    // 巨型雙肩重裝甲＋金邊
    for (const sx of [-1, 1]) {
      const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.30, 10, 8), teamMat);
      pauldron.scale.set(1.05, 0.85, 1.15);
      pauldron.position.set(sx * (m.shoulderX + 0.06), m.shoulderY + 0.08, 0);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.032, 6, 14), goldMat);
      trim.rotation.y = Math.PI / 2;
      trim.position.set(sx * (m.shoulderX + 0.12), m.shoulderY + 0.06, 0);
      upperBodyGroup.add(pauldron, trim);
    }

    // 胸甲能量核心＋皇家戰裙甲片
    const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), accentGlowMat);
    chestCore.position.set(0, m.shoulderY - 0.18, -m.chestTopR * 0.85);
    const tasset = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.07), teamMat);
    tasset.position.set(0, m.hipY - 0.14, -m.hipR * 0.82);
    const booster = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.42, 10), darkMetalMat);
    booster.rotation.x = Math.PI / 2;
    booster.position.set(0, m.shoulderY - 0.15, 0.38);
    const boosterGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 10), accentGlowMat);
    boosterGlow.rotation.x = Math.PI / 2;
    boosterGlow.position.set(0, m.shoulderY - 0.15, 0.58);
    upperBodyGroup.add(chestCore, tasset, booster, boosterGlow);

    // 火箭能量巨鎚
    const hammer = new THREE.Group();
    hammer.position.set(0.06, -m.armLen + 0.12, -0.35);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.9, 8), darkMetalMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.35;
    const headBlock = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.48, 0.48), metalMat);
    headBlock.position.z = -1.22;
    const goldEdge = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.52), goldMat);
    goldEdge.position.z = -1.22;
    const energyCore = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.18, 0.24), accentGlowMat);
    energyCore.position.z = -1.22;
    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.28, 8), accentGlowMat);
    nozzle.rotation.x = -Math.PI / 2;
    nozzle.position.z = -0.88;
    hammer.add(shaft, headBlock, goldEdge, energyCore, nozzle);
    rightArmPivot.add(hammer);
  } else if (heroId === 'titan') {
    // --- 4. 泰坦：遠古玄武岩結晶重裝機甲＋雙手巨型岩晶動力拳套＋核融合胸膛 ---
    const stoneMat = stdMat(0x475569, 0.88, 0.14);
    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.3, 5), accentGlowMat);
      horn.position.set(sx * 0.16, 0.22, 0.04);
      horn.rotation.z = -sx * 0.35;
      headGroup.add(horn);

      // 不對稱玄武岩結晶巨肩
      const rockSh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), stoneMat);
      rockSh.scale.set(1.15, 0.95, 1.15);
      rockSh.position.set(sx * (m.shoulderX + 0.08), m.shoulderY + 0.12, 0);
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.42, 5), accentGlowMat);
      shard.position.set(sx * (m.shoulderX + 0.14), m.shoulderY + 0.42, 0.02);
      shard.rotation.z = -sx * 0.28;
      upperBodyGroup.add(rockSh, shard);
    }
    headTopY = m.headY + 0.42;

    // 胸口青晶核融合爐＋背後玄武岩晶脊
    const reactorRing = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 8, 16), darkMetalMat);
    reactorRing.position.set(0, m.shoulderY - 0.18, -m.chestTopR * 0.88);
    const reactorCore = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), accentGlowMat);
    reactorCore.position.set(0, m.shoulderY - 0.18, -m.chestTopR * 0.86);
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.78, 6), accentGlowMat);
    spine.position.set(0, m.shoulderY - 0.15, 0.46);
    upperBodyGroup.add(reactorRing, reactorCore, spine);

    // 雙手重裝岩晶動力拳套（對應左鍵重拳＋右鍵巨石！）
    const makeGauntlet = () => {
      const g = new THREE.Group();
      g.position.set(0, -m.armLen + 0.04, -0.06);
      const fist = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.36), stoneMat);
      const knuck = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.18), accentGlowMat);
      knuck.position.set(0, -0.06, -0.14);
      g.add(fist, knuck);
      return g;
    };
    leftArmPivot.add(makeGauntlet());
    rightArmPivot.add(makeGauntlet());
  } else if (heroId === 'starwhisper') {
    // --- 5. 星語：優雅星界魔女（女）— 科技魔女尖帽＋銀紫長髮＋星空漸層長裙＋雙重星環＋月牙魔杖 ---
    const hairMat = stdMat(0xd8b4fe, 0.48, 0.15);
    const hatMat = stdMat(0x3b0764, 0.42, 0.25);

    // 飄逸銀紫長髮（左右垂落＋背後長髮瀑）
    const hairBack = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.68, 10), hairMat);
    hairBack.position.set(0, -0.24, 0.12);
    hairBack.rotation.x = 0.18;
    const hairL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.035, 0.38, 8), hairMat);
    hairL.position.set(-0.16, -0.12, -0.04);
    const hairR = hairL.clone();
    hairR.position.x = 0.16;
    headGroup.add(hairBack, hairL, hairR);

    // 風格化星界魔女尖帽（微斜更俏麗！）
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.15, 0.02);
    hatGroup.rotation.z = -0.1;
    hatGroup.rotation.x = -0.08;
    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.03, 18), hatMat);
    const hatRing = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.016, 6, 20), goldMat);
    hatRing.rotation.x = Math.PI / 2;
    const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.46, 12), hatMat);
    hatCone.position.y = 0.23;
    const hatBand = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 8, 18), accentGlowMat);
    hatBand.rotation.x = Math.PI / 2;
    hatBand.position.y = 0.05;
    hatGroup.add(hatBrim, hatRing, hatCone, hatBand);
    headGroup.add(hatGroup);
    headTopY = m.headY + 0.62;

    // 層次感星空法袍裙擺＋金色束腰
    const skirtOuter = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.72, 12, 1, true), torsoMat);
    skirtOuter.material.side = THREE.DoubleSide;
    skirtOuter.position.y = m.hipY - 0.24;
    const skirtTrim = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.024, 6, 20), goldMat);
    skirtTrim.rotation.x = Math.PI / 2;
    skirtTrim.position.y = m.hipY - 0.59;
    const corset = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.18, 10), goldMat);
    corset.scale.set(1, 1, 0.76);
    corset.position.y = m.hipY + 0.22;
    rigGroup.add(skirtOuter, skirtTrim);
    upperBodyGroup.add(corset);

    // 背後雙重旋轉奧術星環＋4 顆小星晶
    const haloGroup = new THREE.Group();
    haloGroup.position.set(0, m.shoulderY + 0.06, 0.34);
    haloGroup.add(
      new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.036, 8, 24), accentGlowMat),
      new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.024, 6, 18), goldMat)
    );
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), accentGlowMat);
      star.position.set(Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0);
      haloGroup.add(star);
    }
    backOrnament = haloGroup;
    upperBodyGroup.add(haloGroup);

    // 月牙水晶魔杖
    const staff = new THREE.Group();
    staff.position.set(0, -m.armLen + 0.34, -0.26);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 1.72, 8), goldMat);
    const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.032, 8, 16, Math.PI * 1.45), goldMat);
    crescent.position.y = 0.92;
    crescent.rotation.z = 0.4;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), accentGlowMat);
    gem.position.y = 0.92;
    staff.add(rod, crescent, gem);
    rightArmPivot.add(staff);
  } else if (heroId === 'volt') {
    // --- 6. 雷鳴：酷炫賽博雷使（男）— 衝天金藍刺蝟髮＋雷電護目鏡＋高領賽博夾克＋背後電弧尖刺環 ---
    const hairMat = stdMat(0x1e40af, 0.4, 0.25, 0x1d4ed8, 0.2);
    const spikeConfigs: Array<[number, number, number, number, number]> = [
      [0, 0.22, -0.02, -0.2, 0],
      [-0.12, 0.18, 0.02, -0.1, 0.42],
      [0.12, 0.18, 0.02, -0.1, -0.42],
      [0, 0.16, 0.14, 0.45, 0],
      [-0.08, 0.15, 0.12, 0.35, 0.32],
      [0.08, 0.15, 0.12, 0.35, -0.32],
    ];
    for (const [hx, hy, hz, rx, rz] of spikeConfigs) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 5), hairMat);
      sp.position.set(hx, hy, hz);
      sp.rotation.set(rx, 0, rz);
      headGroup.add(sp);
    }
    const goldStreak = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.24, 4), accentGlowMat);
    goldStreak.position.set(0.04, 0.23, -0.06);
    goldStreak.rotation.set(-0.28, 0, -0.12);
    headGroup.add(goldStreak);
    headTopY = m.headY + 0.36;

    // 高領賽博機能短夾克領口＋胸口閃電標記
    const highCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.16, 10, 1, true), darkMetalMat);
    highCollar.material.side = THREE.DoubleSide;
    highCollar.position.y = m.shoulderY + 0.1;
    const boltMark = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.05), accentGlowMat);
    boltMark.position.set(0, m.shoulderY - 0.18, -m.chestTopR * 0.74);
    boltMark.rotation.z = 0.24;
    upperBodyGroup.add(highCollar, boltMark);

    // 背後高速旋轉特斯拉高壓雷電環
    const voltRing = new THREE.Group();
    voltRing.position.set(0, m.shoulderY + 0.04, 0.32);
    voltRing.add(new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.038, 6, 18), accentGlowMat));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.28, 4), accentGlowMat);
      spike.position.set(Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0);
      spike.rotation.z = a - Math.PI / 2;
      voltRing.add(spike);
    }
    backOrnament = voltRing;
    upperBodyGroup.add(voltRing);

    // 雙手懸浮電漿球＋導雷護腕
    const makeCoil = () => {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 6, 14), goldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -m.armLen + 0.12;
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), accentGlowMat);
      orb.position.set(0, -m.armLen - 0.04, -0.06);
      g.add(ring, orb);
      return g;
    };
    leftArmPivot.add(makeCoil());
    rightArmPivot.add(makeCoil());
  } else if (heroId === 'shadowblade') {
    // --- 7. 影刃：暗夜忍者（男）— 忍者兜帽＋金屬護額＋雙尾飄揚緋紅能量圍巾＋雙手緋紅能量刃 ---
    const hood = new THREE.Mesh(new THREE.SphereGeometry(m.headR * 1.06, 12, 10), darkMetalMat);
    hood.scale.set(0.98, 1.06, 1.04);
    const headband = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.06), metalMat);
    headband.position.set(0, 0.1, -m.headR * 0.96);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.035, 0.07), accentGlowMat);
    crest.position.set(0, 0.1, -m.headR * 0.97);
    headGroup.add(hood, headband, crest);

    // 忍甲緋紅斜線胸甲＋護頸圍巾領
    const scarfNeck = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.055, 8, 14), accentGlowMat);
    scarfNeck.rotation.x = Math.PI / 2;
    scarfNeck.position.y = m.shoulderY + 0.08;
    const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.05), accentGlowMat);
    chestStripe.position.set(0, m.shoulderY - 0.18, -m.chestTopR * 0.74);
    chestStripe.rotation.z = -0.45;
    upperBodyGroup.add(scarfNeck, chestStripe);

    // 雙尾飄揚緋紅忍者圍巾（跑動迎風向後飄！）
    const scarfGroup = new THREE.Group();
    scarfGroup.position.set(0, m.shoulderY + 0.06, 0.22);
    const tail1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.92, 0.04), accentGlowMat);
    tail1.geometry.translate(0, -0.46, 0);
    tail1.position.x = -0.07;
    tail1.rotation.z = 0.08;
    const tail2 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.74, 0.04), accentGlowMat);
    tail2.geometry.translate(0, -0.37, 0);
    tail2.position.x = 0.08;
    tail2.rotation.z = -0.12;
    scarfGroup.add(tail1, tail2);
    backOrnament = scarfGroup;
    upperBodyGroup.add(scarfGroup);

    // 雙手修長緋紅忍者能量短太刀
    const makeBlade = () => {
      const g = new THREE.Group();
      g.position.set(0, -m.armLen + 0.04, -0.06);
      const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6), darkMetalMat);
      hilt.rotation.x = Math.PI / 2;
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 0.04), metalMat);
      guard.position.z = -0.1;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.86, 4), accentGlowMat);
      blade.rotation.x = -Math.PI / 2;
      blade.scale.set(0.32, 1, 1);
      blade.position.z = -0.54;
      g.add(hilt, guard, blade);
      return g;
    };
    leftArmPivot.add(makeBlade());
    rightArmPivot.add(makeBlade());
  } else if (heroId === 'frostfang') {
    // --- 8. 霜牙：冷豔寒冰女刺客（女）— 冰白高馬尾＋寒冰髮冠＋半面雪巾面罩＋毛領短大衣＋反握雙冰短匕 ---
    const iceHairMat = stdMat(0xe0f2fe, 0.35, 0.18, 0x38bdf8, 0.12);
    const furMat = stdMat(0xf8fafc, 0.85, 0.02);

    // 冰藍劉海＋俐落高馬尾＋頭頂冰晶髮冠
    const bangs = new THREE.Mesh(new THREE.SphereGeometry(m.headR * 1.03, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), iceHairMat);
    bangs.position.y = 0.02;
    const ponytail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.66, 8), iceHairMat);
    ponytail.position.set(0, -0.08, 0.24);
    ponytail.rotation.x = 0.42;
    const tiara = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 4), accentGlowMat);
    tiara.position.set(0, 0.22, -0.08);
    // 下半臉寒冰潛行半面罩
    const halfMask = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.13, 10), torsoMat);
    halfMask.position.set(0, -0.06, -0.04);
    headGroup.add(bangs, ponytail, tiara, halfMask);
    headTopY = m.headY + 0.32;

    // 雪白毛領大衣肩圈＋短大衣下擺
    const furCollar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.068, 8, 16), furMat);
    furCollar.rotation.x = Math.PI / 2;
    furCollar.position.y = m.shoulderY + 0.05;
    const coatSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 0.32, 10, 1, true), torsoMat);
    coatSkirt.material.side = THREE.DoubleSide;
    coatSkirt.position.y = m.hipY - 0.06;
    upperBodyGroup.add(furCollar, coatSkirt);

    // 半透明晶瑩冰晶披巾
    const iceCapeMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.72,
      roughness: 0.18,
    });
    const iceCape = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.86, 0.04), iceCapeMat);
    iceCape.geometry.translate(0, -0.43, 0);
    iceCape.position.set(0, m.shoulderY + 0.02, 0.22);
    backOrnament = iceCape;
    upperBodyGroup.add(iceCape);

    // 雙手「反握」冰短匕首（刀尖朝身後下方，完全呼應技能重製！）
    const makeReverseIceDagger = () => {
      const g = new THREE.Group();
      g.position.set(0, -m.armLen + 0.04, 0);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 6), darkMetalMat);
      grip.rotation.x = Math.PI / 2;
      const iceBlade = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.56, 4), accentGlowMat);
      iceBlade.rotation.x = Math.PI / 2; // 刀尖朝 +Z（反握姿態！）
      iceBlade.scale.set(0.36, 1, 1);
      iceBlade.position.z = 0.34;
      g.add(grip, iceBlade);
      return g;
    };
    leftArmPivot.add(makeReverseIceDagger());
    rightArmPivot.add(makeReverseIceDagger());
  } else if (heroId === 'dawnlight') {
    // --- 9. 晨光：溫柔聖光女武神（女）— 金色波浪長髮＋懸浮神聖光環＋白金層次聖袍＋多片發光羽翼＋太陽權杖 ---
    const blondeMat = stdMat(0xfde68a, 0.42, 0.18);
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(m.headR * 1.05, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), blondeMat);
    hairCap.position.y = 0.02;
    const hairFlow = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.52, 10), blondeMat);
    hairFlow.position.set(0, -0.22, 0.09);
    // 頭頂傾斜懸浮神聖光環
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.024, 8, 22), accentGlowMat);
    halo.rotation.x = Math.PI / 2 - 0.18;
    halo.position.set(0, 0.30, 0.05);
    headGroup.add(hairCap, hairFlow, halo);
    headTopY = m.headY + 0.38;

    // 白金女武神層次裙擺＋金色胸徽
    const gown = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.68, 12, 1, true), whiteMat);
    gown.material.side = THREE.DoubleSide;
    gown.position.y = m.hipY - 0.22;
    const gownGold = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.024, 6, 20), goldMat);
    gownGold.rotation.x = Math.PI / 2;
    gownGold.position.y = m.hipY - 0.55;
    const chestSun = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), goldMat);
    chestSun.position.set(0, m.shoulderY - 0.14, -m.chestTopR * 0.78);
    rigGroup.add(gown, gownGold);
    upperBodyGroup.add(chestSun);

    // 背後多片層次發光天使羽翼（每側 3 片羽毛葉片！）
    const wings = new THREE.Group();
    wings.position.set(0, m.shoulderY + 0.02, 0.26);
    const featherSpecs: Array<[number, number, number]> = [
      [1.05, 0.20, 0.34],
      [0.86, 0.17, 0.12],
      [0.64, 0.14, -0.10],
    ];
    for (const sx of [-1, 1]) {
      featherSpecs.forEach(([len, h, tilt], idx) => {
        const feather = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.04), idx === 0 ? accentGlowMat : goldMat);
        feather.position.set(sx * (0.24 + len * 0.45), 0.14 - idx * 0.15, idx * 0.03);
        feather.rotation.z = sx * -tilt;
        feather.rotation.y = sx * 0.22;
        wings.add(feather);
      });
    }
    backOrnament = wings;
    upperBodyGroup.add(wings);

    // 太陽輪聖光權杖
    const staff = new THREE.Group();
    staff.position.set(0, -m.armLen + 0.34, -0.26);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 1.72, 8), whiteMat);
    const sunRing = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.032, 8, 20), goldMat);
    sunRing.position.y = 0.92;
    const healCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), stdMat(0x4ade80, 0.2, 0.2, 0x4ade80, 1.6));
    healCore.position.y = 0.92;
    staff.add(pole, sunRing, healCore);
    rightArmPivot.add(staff);
  } else if (heroId === 'pulse') {
    // --- 10. 律動：活潑街頭女 DJ（女）— 霓虹薄荷雙馬尾丸子頭＋發光大耳機＋短版潮衣裙＋低音砲＋霓虹 EQ 光環 ---
    const mintHairMat = stdMat(0x2dd4bf, 0.38, 0.15, 0x10b981, 0.22);
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(m.headR * 1.04, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), darkMetalMat);
    hairTop.position.y = 0.02;
    headGroup.add(hairTop);

    // 活潑雙高馬尾（黑綠漸層感）
    for (const sx of [-1, 1]) {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), mintHairMat);
      bun.position.set(sx * 0.19, 0.15, 0.08);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.48, 8), mintHairMat);
      tail.position.set(sx * 0.26, -0.05, 0.14);
      tail.rotation.z = sx * 0.32;
      tail.rotation.x = 0.22;
      headGroup.add(bun, tail);
    }

    // 街頭炫光頭戴式大 DJ 耳機
    const band = new THREE.Mesh(new THREE.TorusGeometry(m.headR * 1.12, 0.028, 8, 18, Math.PI), darkMetalMat);
    band.position.y = 0.04;
    for (const sx of [-1, 1]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.065, 12), darkMetalMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(sx * (m.headR + 0.02), 0.02, 0);
      const cupRing = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.016, 6, 14), accentGlowMat);
      cupRing.rotation.y = Math.PI / 2;
      cupRing.position.set(sx * (m.headR + 0.055), 0.02, 0);
      headGroup.add(cup, cupRing);
    }
    headGroup.add(band);
    headTopY = m.headY + 0.30;

    // 街頭霓虹短裙＋短版連帽外套亮綠滾邊
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.30, 0.26, 12), stdMat(0x14532d, 0.55, 0.1));
    skirt.position.y = m.hipY - 0.04;
    const jacketTrim = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.022, 6, 16), accentGlowMat);
    jacketTrim.rotation.x = Math.PI / 2;
    jacketTrim.position.y = m.hipY + 0.20;
    upperBodyGroup.add(skirt, jacketTrim);

    // 背後旋轉霓虹多色 EQ 音波光環
    const eqHalo = new THREE.Group();
    eqHalo.position.set(0, m.shoulderY + 0.02, 0.30);
    eqHalo.add(
      new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.036, 8, 22), accentGlowMat),
      new THREE.Mesh(new THREE.TorusGeometry(0.30, 0.026, 6, 16), stdMat(0xfde047, 0.2, 0.2, 0xfde047, 1.3))
    );
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.04), stdMat(0x38bdf8, 0.2, 0.2, 0x38bdf8, 1.3));
      bar.position.set(Math.cos(a) * 0.41, Math.sin(a) * 0.41, 0);
      bar.rotation.z = a;
      eqHalo.add(bar);
    }
    backOrnament = eqHalo;
    upperBodyGroup.add(eqHalo);

    // 街頭低音砲音波發射器
    const blaster = new THREE.Group();
    blaster.position.set(0, -m.armLen + 0.06, -0.28);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.62, 10), darkMetalMat);
    body.rotation.x = Math.PI / 2;
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.12, 0.24, 14), accentGlowMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.z = -0.38;
    const eqRing = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.028, 8, 18), stdMat(0xfde047, 0.2, 0.2, 0xfde047, 1.3));
    eqRing.position.z = -0.50;
    blaster.add(body, cone, eqRing);
    rightArmPivot.add(blaster);
  }

  addCastShadow(rigGroup);

  return {
    rigGroup,
    upperBodyGroup,
    leftLegPivot,
    rightLegPivot,
    leftArmPivot,
    rightArmPivot,
    backOrnament,
    torsoMat,
    baseBodyHex,
    bodyScale: m.bodyScale,
    headTopY,
  };
}

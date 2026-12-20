import * as THREE from 'three';
import { Hero } from '../entities/Hero';
import { HERO_CONFIGS, HeroId } from '../game/types/HeroTypes';
import { Vec3 } from '../game/types/Team';
import { AudioManager } from './AudioManager';
import { VfxManager } from './VfxManager';

export type SkillSlotKey = 'primary' | 'secondary' | 'skillQ' | 'skillE';

interface ShowcaseTarget {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  stunStars: THREE.Group;
  basePos: Vec3;
  offsetPos: Vec3;
  hitFlash: number;
  stunTimer: number;
}

interface ScheduledDemoAction {
  delay: number;
  run: () => void;
}

/**
 * 主介面「英雄圖鑑＆即時 3D 技能展示台」專用場景舞台
 * - 圓形聚光燈展台＋隨角色配色變化的科技光環
 * - 真實 3D 可動英雄模型（支援滑鼠拖曳 360° 欣賞）
 * - 3 座全息測試假人（會受擊閃白、擊退回彈、暈眩轉金星！）
 * - 支援全 10 英雄 × 4 技能 = 40 組即時動作＋特效＋音效展示！
 */
export class HeroShowcaseStage {
  public readonly group = new THREE.Group();

  private hero: Hero;
  private heroId: HeroId = 'ironwall';
  private readonly heroBasePos: Vec3 = { x: 0, y: 0, z: 2.0 };
  private heroAnimOffset: Vec3 = { x: 0, y: 0, z: 0 };
  private heroAnimVel: Vec3 = { x: 0, y: 0, z: 0 };
  private shieldDemoTimer = 0;

  private readonly accentRingMat: THREE.MeshBasicMaterial;
  private readonly pedestalTrimMat: THREE.MeshStandardMaterial;
  private readonly targets: ShowcaseTarget[] = [];
  private readonly scheduled: ScheduledDemoAction[] = [];

  private orbitYaw = 0.58;
  private orbitPitch = 0.28;
  private orbitDist = 11.2;
  private autoRotateTimer = 0;

  constructor() {
    // 1. 深色金屬質感圓形展示舞台地板
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(15.5, 16.5, 0.4, 48),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.72,
        metalness: 0.25,
      })
    );
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // 舞台格線光環
    const grid = new THREE.PolarGridHelper(14.5, 12, 6, 48, 0x334155, 0x1e293b);
    grid.position.y = 0.02;
    this.group.add(grid);

    // 英雄腳下發光底座
    this.pedestalTrimMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.9,
      roughness: 0.35,
    });
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.7, 2.0, 0.14, 24),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.4 })
    );
    pedestal.position.set(this.heroBasePos.x, 0.07, this.heroBasePos.z);
    const pedestalRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.055, 8, 32),
      this.pedestalTrimMat
    );
    pedestalRing.rotation.x = Math.PI / 2;
    pedestalRing.position.set(this.heroBasePos.x, 0.14, this.heroBasePos.z);

    this.accentRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    });
    const outerGlowRing = new THREE.Mesh(new THREE.RingGeometry(8.6, 8.9, 56), this.accentRingMat);
    outerGlowRing.rotation.x = -Math.PI / 2;
    outerGlowRing.position.y = 0.03;

    this.group.add(pedestal, pedestalRing, outerGlowRing);

    // 2. 建立 3 座前方全息訓練標靶（方便呈現連鎖閃電、扇形橫掃與範圍大招！）
    const targetCoords: Vec3[] = [
      { x: 0, y: 0, z: -4.2 },
      { x: 2.6, y: 0, z: -5.2 },
      { x: -2.6, y: 0, z: -5.2 },
    ];
    for (const pos of targetCoords) {
      const target = this.createHoloTarget(pos);
      this.targets.push(target);
      this.group.add(target.group);
    }

    // 3. 建立展示用英雄實體
    this.hero = new Hero('showcase-hero', 'blue', this.heroId, this.heroBasePos, false);
    this.hero.facingYaw = 0;
    this.group.add(this.hero.mesh);
    this.syncStageAccent();
  }

  private createHoloTarget(basePos: Vec3): ShowcaseTarget {
    const group = new THREE.Group();
    group.position.set(basePos.x, basePos.y, basePos.z);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      emissive: 0xbe123c,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.86,
      roughness: 0.35,
    });
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.65, 0.78, 0.18, 16),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 })
    );
    base.position.y = 0.09;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 1.05, 12), bodyMat);
    torso.position.y = 0.9;
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), bodyMat);
    head.position.y = 1.72;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.78, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfb7185,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;

    // 被控場暈眩時旋轉的金色星星
    const stunStars = new THREE.Group();
    stunStars.position.y = 2.28;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2;
      const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), starMat);
      st.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
      stunStars.add(st);
    }
    stunStars.visible = false;

    group.add(base, torso, head, ring, stunStars);
    return {
      group,
      bodyMat,
      stunStars,
      basePos: { ...basePos },
      offsetPos: { x: 0, y: 0, z: 0 },
      hitFlash: 0,
      stunTimer: 0,
    };
  }

  public setHero(heroId: HeroId): void {
    this.heroId = heroId;
    this.scheduled.length = 0;
    this.shieldDemoTimer = 0;
    this.heroAnimOffset = { x: 0, y: 0, z: 0 };
    this.heroAnimVel = { x: 0, y: 0, z: 0 };

    this.group.remove(this.hero.mesh);
    this.hero = new Hero('showcase-hero', 'blue', heroId, this.heroBasePos, false);
    this.hero.facingYaw = 0;
    this.group.add(this.hero.mesh);
    this.syncStageAccent();
    this.resetTargets();
  }

  public getHeroId(): HeroId {
    return this.heroId;
  }

  public dragRotate(deltaX: number): void {
    this.orbitYaw -= deltaX * 0.009;
    this.autoRotateTimer = 4.0;
  }

  private syncStageAccent(): void {
    const hex = HERO_CONFIGS[this.heroId].accentHex;
    this.accentRingMat.color.setHex(hex);
    this.pedestalTrimMat.color.setHex(hex);
    this.pedestalTrimMat.emissive.setHex(hex);
  }

  private resetTargets(): void {
    for (const t of this.targets) {
      t.offsetPos = { x: 0, y: 0, z: 0 };
      t.hitFlash = 0;
      t.stunTimer = 0;
    }
  }

  private hitTarget(idx: number, pushZ = 0, stunSec = 0): void {
    const t = this.targets[idx];
    if (!t) return;
    t.hitFlash = 0.25;
    t.offsetPos.z += pushZ;
    if (stunSec > 0) t.stunTimer = Math.max(t.stunTimer, stunSec);
  }

  private schedule(delay: number, run: () => void): void {
    this.scheduled.push({ delay, run });
  }

  /**
   * 一鍵演示指定英雄的左鍵／右鍵／Q／E 真實 3D 技能動畫、特效與音效！
   */
  public playSkillDemo(slot: SkillSlotKey, vfx: VfxManager, audio: AudioManager): string {
    this.scheduled.length = 0;
    this.heroAnimOffset = { x: 0, y: 0, z: 0 };
    this.heroAnimVel = { x: 0, y: 0, z: 0 };
    this.shieldDemoTimer = 0;
    this.hero.shieldActive = false;
    this.hero.stealthTimer = 0;
    this.resetTargets();

    // 演示技能時平滑對準最佳觀賞側面斜角
    this.orbitYaw = 0.62;
    this.autoRotateTimer = 5.0;

    const id = this.heroId;
    const cfg = HERO_CONFIGS[id];
    const sk = cfg.skills[slot];
    const muzzle = (): Vec3 => ({
      x: this.hero.position.x + 0.3,
      y: this.hero.position.y + 1.48,
      z: this.hero.position.z - 0.9,
    });
    const t0: Vec3 = { x: 0, y: 1.35, z: -4.2 };
    const t1: Vec3 = { x: 2.6, y: 1.35, z: -5.2 };
    const t2: Vec3 = { x: -2.6, y: 1.35, z: -5.2 };

    // === 1. 鷹眼 ===
    if (id === 'hawkeye') {
      if (slot === 'primary') {
        for (let i = 0; i < 3; i++) {
          this.schedule(i * 0.16, () => {
            this.hero.triggerRecoil();
            audio.playLaserShot(false);
            vfx.spawnBeam(muzzle(), t0, 0x38bdf8, 0.05, 0.14);
            vfx.spawnImpactBurst(t0, 0x38bdf8, 0.45);
            this.hitTarget(0, -0.35);
          });
        }
      } else if (slot === 'secondary') {
        // 快槍清空 6 發左輪！
        for (let i = 0; i < 6; i++) {
          this.schedule(i * 0.09, () => {
            this.hero.triggerRecoil();
            audio.playLaserShot(true);
            const jitterPt: Vec3 = {
              x: t0.x + (Math.random() - 0.5) * 0.6,
              y: t0.y + (Math.random() - 0.5) * 0.4,
              z: t0.z,
            };
            vfx.spawnBeam(muzzle(), jitterPt, 0xfde047, 0.05, 0.12);
            vfx.spawnImpactBurst(jitterPt, 0xfde047, 0.45);
            this.hitTarget(0, -0.2);
          });
        }
      } else if (slot === 'skillQ') {
        audio.playJumpPad();
        this.heroAnimVel = { x: 10.5, y: 3.5, z: 0 };
        vfx.spawnShockwave(this.hero.position, 2.6, 0x38bdf8, 0.4);
      } else {
        // 死眼鎖定：站定蓄勢鎖定 3 目標後一口氣必殺貫穿！
        audio.playUltimateActivate();
        vfx.spawnShockwave(this.hero.position, 4.2, 0xfacc15, 0.6, 3.6);
        this.schedule(1.2, () => {
          this.hero.triggerRecoil();
          audio.playSniperBeam();
          [t0, t1, t2].forEach((pt, idx) => {
            vfx.spawnBeam(muzzle(), pt, 0xfde047, 0.095, 0.3);
            vfx.spawnImpactBurst(pt, 0xfacc15, 0.8);
            this.hitTarget(idx, -0.9);
          });
        });
      }
    }
    // === 2. 赤焰 ===
    else if (id === 'blaze') {
      if (slot === 'primary') {
        this.hero.triggerRecoil();
        audio.playShotgunBlast();
        [t0, t1, t2, { x: 0.7, y: 1.5, z: -4.2 }, { x: -0.7, y: 1.2, z: -4.2 }].forEach((pt) => {
          vfx.spawnBeam(muzzle(), pt, 0xfb923c, 0.04, 0.12);
          vfx.spawnImpactBurst(pt, 0xf97316, 0.42);
        });
        this.hitTarget(0, -0.65);
        this.hitTarget(1, -0.35);
        this.hitTarget(2, -0.35);
      } else if (slot === 'secondary') {
        // 燃燒彈留下持續地面火海！
        this.hero.triggerRecoil();
        audio.playShotgunBlast();
        vfx.spawnBeam(muzzle(), { x: 0, y: 0.2, z: -4.4 }, 0xf97316, 0.08, 0.2);
        vfx.spawnShockwave({ x: 0, y: 0, z: -4.4 }, 4.6, 0xf97316, 0.5, 2.8);
        vfx.spawnPersistentZone({ x: 0, y: 0, z: -4.4 }, 4.6, 0xf97316, 2.8);
        this.hitTarget(0, -0.4);
        this.hitTarget(1, -0.3);
        this.hitTarget(2, -0.3);
      } else if (slot === 'skillQ') {
        // 腳下丟爆破手榴彈，敵人炸飛、自己無傷向後飛越！
        audio.playJumpPad();
        vfx.spawnShockwave({ x: 0, y: 0.2, z: 0.2 }, 4.8, 0xf97316, 0.5, 3.0);
        this.heroAnimVel = { x: 0, y: 9.8, z: 6.2 };
        this.hitTarget(0, -1.2);
      } else {
        // 重型火箭筒單發超大爆炸擊飛！
        audio.playUltimateActivate();
        vfx.spawnShockwave(this.hero.position, 3.8, 0xf97316, 0.45, 3.0);
        this.schedule(0.55, () => {
          this.hero.triggerRecoil();
          audio.playShotgunBlast();
          vfx.spawnBeam(muzzle(), t0, 0xf97316, 0.12, 0.24);
          vfx.spawnShockwave({ x: 0, y: 0, z: -4.4 }, 6.2, 0xf97316, 0.65, 5.2);
          vfx.spawnImpactBurst(t0, 0xfde047, 1.3);
          this.hitTarget(0, -2.0);
          this.hitTarget(1, -1.6);
          this.hitTarget(2, -1.6);
        });
      }
    }
    // === 3. 鐵壁 ===
    else if (id === 'ironwall') {
      if (slot === 'primary') {
        this.hero.triggerMeleeSwing();
        audio.playMeleeSwing(true);
        vfx.spawnMeleeCleave(this.hero.position, 0, 5.4, (120 * Math.PI) / 180, 0x60a5fa);
        this.schedule(0.12, () => {
          vfx.spawnImpactBurst(t0, 0x93c5fd, 0.65);
          this.hitTarget(0, -0.6);
          this.hitTarget(1, -0.4);
          this.hitTarget(2, -0.4);
        });
      } else if (slot === 'secondary') {
        // 舉盾並現場模擬敵方子彈＋近戰衝擊全被正面能量盾擋下！
        this.shieldDemoTimer = 2.4;
        this.hero.shieldActive = true;
        audio.playShieldBlock();
        for (let i = 0; i < 3; i++) {
          this.schedule(0.25 + i * 0.45, () => {
            const shieldHitPt: Vec3 = {
              x: (i - 1) * 0.85,
              y: 1.5,
              z: this.hero.position.z - 1.65,
            };
            vfx.spawnBeam(i === 0 ? t2 : i === 1 ? t0 : t1, shieldHitPt, 0xfb7185, 0.06, 0.16);
            vfx.spawnImpactBurst(shieldHitPt, 0x38bdf8, 0.72);
            this.hero.shieldHitFlash = 1.0;
            audio.playShieldBlock();
          });
        }
      } else if (slot === 'skillQ') {
        audio.playMeleeSwing(true);
        vfx.spawnShockwave(this.hero.position, 2.6, 0x60a5fa, 0.35);
        this.heroAnimVel = { x: 0, y: 0, z: -15.0 };
        this.schedule(0.32, () => {
          vfx.spawnShockwave({ x: 0, y: 0, z: -3.2 }, 3.4, 0x60a5fa, 0.4);
          this.hitTarget(0, -1.8);
          audio.playHitConfirm(true);
        });
      } else {
        audio.playUltimateActivate();
        this.heroAnimVel = { x: 0, y: 9.0, z: -2.0 };
        this.schedule(0.42, () => {
          vfx.spawnShockwave(this.hero.position, 7.6, 0xfacc15, 0.65, 3.2);
          audio.playMeleeSwing(true);
          this.hitTarget(0, -0.5, 2.0);
          this.hitTarget(1, -0.5, 2.0);
          this.hitTarget(2, -0.5, 2.0);
        });
      }
    }
    // === 4. 泰坦 ===
    else if (id === 'titan') {
      if (slot === 'primary') {
        for (let i = 0; i < 2; i++) {
          this.schedule(i * 0.28, () => {
            this.hero.triggerMeleeSwing();
            audio.playMeleeSwing(true);
            vfx.spawnMeleeCleave(this.hero.position, 0, 4.8, (105 * Math.PI) / 180, 0x2dd4bf);
            vfx.spawnImpactBurst(t0, 0x2dd4bf, 0.6);
            this.hitTarget(0, -0.45);
          });
        }
      } else if (slot === 'secondary') {
        // 舉起巨石丟出，直擊暈眩＋周圍震飛！
        this.hero.triggerRecoil();
        audio.playMeleeSwing(true);
        vfx.spawnBeam(muzzle(), t0, 0x94a3b8, 0.16, 0.22);
        this.schedule(0.18, () => {
          vfx.spawnShockwave({ x: 0, y: 0, z: -4.2 }, 4.8, 0x2dd4bf, 0.5, 2.8);
          this.hitTarget(0, -0.8, 1.5);
          this.hitTarget(1, -1.2);
          this.hitTarget(2, -1.2);
        });
      } else if (slot === 'skillQ') {
        // 踩地立起石頭牆壁衝擊特效！
        audio.playMeleeSwing(true);
        vfx.spawnShockwave({ x: 0, y: 0, z: -1.4 }, 4.4, 0x2dd4bf, 0.55, 3.0);
        vfx.spawnRisingSoundWave(this.hero.position, 0, 4.2, 0x64748b);
      } else {
        // 蓄力大地重擊（0.85s 警示圈後震飛暈眩全部標靶！）
        audio.playUltimateActivate();
        vfx.spawnDelayedRing(this.hero.position, 7.6, 0x2dd4bf, 0.85);
        this.schedule(0.85, () => {
          audio.playMeleeSwing(true);
          vfx.spawnShockwave(this.hero.position, 8.2, 0x2dd4bf, 0.7, 4.5);
          this.hitTarget(0, -0.9, 1.8);
          this.hitTarget(1, -0.9, 1.8);
          this.hitTarget(2, -0.9, 1.8);
        });
      }
    }
    // === 5. 星語 ===
    else if (id === 'starwhisper') {
      if (slot === 'primary') {
        this.hero.triggerRecoil();
        audio.playMagicCast();
        vfx.spawnBeam(muzzle(), t0, 0xd8b4fe, 0.09, 0.24);
        vfx.spawnImpactBurst(t0, 0xd8b4fe, 0.65);
        this.hitTarget(0, -0.45);
      } else if (slot === 'secondary') {
        this.hero.triggerRecoil();
        audio.playMagicCast();
        vfx.spawnDelayedRing({ x: 0, y: 0, z: -4.4 }, 3.6, 0xe879f9, 0.5);
        this.schedule(0.5, () => {
          vfx.spawnShockwave({ x: 0, y: 0, z: -4.4 }, 3.6, 0xe879f9, 0.5, 5.2);
          audio.playHitConfirm(true);
          this.hitTarget(0, -0.7);
          this.hitTarget(1, -0.5);
          this.hitTarget(2, -0.5);
        });
      } else if (slot === 'skillQ') {
        this.hero.triggerRecoil();
        audio.playMagicCast();
        vfx.spawnPersistentZone({ x: 0, y: 0, z: -4.6 }, 4.6, 0x38bdf8, 2.6);
        this.hitTarget(0, 0);
        this.hitTarget(1, 0);
        this.hitTarget(2, 0);
      } else {
        audio.playUltimateActivate();
        vfx.spawnPersistentZone({ x: 0, y: 0, z: -4.6 }, 5.5, 0xe879f9, 2.4);
        for (let w = 0; w < 4; w++) {
          this.schedule(0.2 + w * 0.35, () => {
            [t0, t1, t2].forEach((pt, idx) => {
              vfx.spawnSkyPillar({ x: pt.x, y: 0, z: pt.z }, 0.9, w % 2 === 0 ? 0xf472b6 : 0xc084fc);
              this.hitTarget(idx, -0.2);
            });
          });
        }
      }
    }
    // === 6. 雷鳴 ===
    else if (id === 'volt') {
      if (slot === 'primary') {
        for (let i = 0; i < 2; i++) {
          this.schedule(i * 0.22, () => {
            this.hero.triggerRecoil();
            audio.playLightningZap();
            vfx.spawnChainBolt(muzzle(), t0, 0xfef08a);
            vfx.spawnImpactBurst(t0, 0xfacc15, 0.5);
            this.hitTarget(0, -0.35);
          });
        }
      } else if (slot === 'secondary') {
        // 連鎖閃電彈跳 3 個標靶！
        this.hero.triggerRecoil();
        audio.playLightningZap();
        vfx.spawnChainBolt(muzzle(), t0, 0xfef08a);
        this.hitTarget(0, -0.35);
        this.schedule(0.1, () => {
          vfx.spawnChainBolt(t0, t1, 0xfef08a);
          this.hitTarget(1, -0.35);
          audio.playLightningZap();
        });
        this.schedule(0.2, () => {
          vfx.spawnChainBolt(t1, t2, 0xfef08a);
          this.hitTarget(2, -0.35);
        });
      } else if (slot === 'skillQ') {
        // 三連充能瞬步演示！
        for (let b = 0; b < 3; b++) {
          this.schedule(b * 0.32, () => {
            audio.playLightningZap();
            const start = { x: this.hero.position.x, y: 1.2, z: this.hero.position.z };
            this.heroAnimOffset.z = -1.6 * (b + 1);
            this.heroAnimOffset.x = (b % 2 === 0 ? 1 : -1) * 1.4;
            const end = {
              x: this.heroBasePos.x + this.heroAnimOffset.x,
              y: 1.2,
              z: this.heroBasePos.z + this.heroAnimOffset.z,
            };
            vfx.spawnChainBolt(start, end, 0xfef08a);
            vfx.spawnShockwave(end, 3.4, 0xeab308, 0.35);
          });
        }
      } else {
        // 化身無敵暗黑閃電雷球高速衝刺後 7.5m 引爆暈眩！
        audio.playUltimateActivate();
        this.hero.voltOrbTimer = 1.2;
        this.heroAnimVel = { x: 0, y: 0, z: -14.0 };
        this.schedule(1.15, () => {
          this.hero.voltOrbTimer = 0;
          audio.playLightningZap();
          vfx.spawnShockwave(this.hero.position, 7.5, 0xfacc15, 0.65, 4.6);
          [t0, t1, t2].forEach((pt, idx) => {
            vfx.spawnChainBolt({ x: this.hero.position.x, y: 1.4, z: this.hero.position.z }, pt, 0xfef08a);
            this.hitTarget(idx, -0.7, 1.5);
          });
        });
      }
    }
    // === 7. 影刃 ===
    else if (id === 'shadowblade') {
      if (slot === 'primary') {
        for (let i = 0; i < 2; i++) {
          this.schedule(i * 0.2, () => {
            this.hero.triggerMeleeSwing();
            audio.playMeleeSwing(false);
            vfx.spawnMeleeCleave(this.hero.position, 0, 4.6, (95 * Math.PI) / 180, 0xfb7185);
            vfx.spawnImpactBurst(t0, 0xfb7185, 0.5);
            this.hitTarget(0, -0.3);
          });
        }
      } else if (slot === 'secondary') {
        this.hero.triggerMeleeSwing();
        audio.playMeleeSwing(false);
        this.heroAnimVel = { x: 0, y: 0, z: -18.0 };
        vfx.spawnMeleeCleave(this.hero.position, 0, 5.2, (70 * Math.PI) / 180, 0xfb7185);
        this.schedule(0.22, () => {
          vfx.spawnImpactBurst(t0, 0xfb7185, 0.78);
          this.hitTarget(0, -1.0);
        });
      } else if (slot === 'skillQ') {
        this.hero.stealthTimer = 2.4;
        audio.playMagicCast();
        vfx.spawnShockwave(this.hero.position, 2.8, 0xfb7185, 0.4);
      } else {
        // 影分身回溯演示：留下發光影印並衝出後瞬間回溯回原點！
        audio.playUltimateActivate();
        vfx.spawnPersistentZone(this.hero.position, 1.5, 0xfb7185, 2.2);
        vfx.spawnShockwave(this.hero.position, 3.6, 0xf43f5e, 0.45, 2.4);
        this.heroAnimVel = { x: 0, y: 0, z: -14.0 };
        this.schedule(1.1, () => {
          this.heroAnimOffset = { x: 0, y: 0, z: 0 };
          this.heroAnimVel = { x: 0, y: 0, z: 0 };
          vfx.spawnShockwave(this.hero.position, 4.5, 0xfb7185, 0.5, 3.6);
          audio.playMagicCast();
        });
      }
    }
    // === 8. 霜牙 ===
    else if (id === 'frostfang') {
      if (slot === 'primary') {
        for (let i = 0; i < 2; i++) {
          this.schedule(i * 0.2, () => {
            this.hero.triggerMeleeSwing();
            audio.playMeleeSwing(false);
            vfx.spawnMeleeCleave(this.hero.position, 0, 4.4, (95 * Math.PI) / 180, 0x67e8f9);
            vfx.spawnImpactBurst(t0, 0x22d3ee, 0.5);
            this.hitTarget(0, -0.3);
          });
        }
      } else if (slot === 'secondary') {
        // 投擲冰短匕首標記目標！
        this.hero.triggerRecoil();
        audio.playMeleeSwing(false);
        vfx.spawnBeam(muzzle(), t0, 0x22d3ee, 0.055, 0.22);
        vfx.spawnImpactBurst(t0, 0x67e8f9, 0.72);
        this.hitTarget(0, -0.5);
      } else if (slot === 'skillQ') {
        // 冰封目標並瞬移至其身後背刺！
        audio.playMagicCast();
        const start = { x: this.hero.position.x, y: 1.3, z: this.hero.position.z };
        this.heroAnimOffset.z = -7.6;
        vfx.spawnChainBolt(start, { x: 0, y: 1.3, z: -5.6 }, 0x67e8f9);
        vfx.spawnShockwave({ x: 0, y: 0, z: -4.2 }, 3.4, 0x22d3ee, 0.45);
        this.hitTarget(0, 0, 1.5);
      } else {
        // 超近距極寒刺骨（持續寒毒 4 秒後結冰！）
        audio.playUltimateActivate();
        this.hero.triggerMeleeSwing();
        vfx.spawnMeleeCleave(this.hero.position, 0, 3.8, (80 * Math.PI) / 180, 0x22d3ee);
        this.hitTarget(0, -0.35);
        this.schedule(0.9, () => {
          vfx.spawnShockwave({ x: 0, y: 0, z: -4.2 }, 3.0, 0x67e8f9, 0.5);
          this.hitTarget(0, 0, 1.8);
        });
      }
    }
    // === 9. 晨光（純治療奶媽）===
    else if (id === 'dawnlight') {
      if (slot === 'primary') {
        audio.playHealChime();
        vfx.spawnBeam(muzzle(), t0, 0x4ade80, 0.075, 1.4);
        vfx.spawnBeam(muzzle(), t0, 0xfef08a, 0.032, 1.4);
        vfx.spawnImpactBurst(t0, 0x4ade80, 0.5);
      } else if (slot === 'secondary') {
        this.hero.triggerRecoil();
        audio.playHealChime();
        vfx.spawnBeam(muzzle(), t0, 0xfde047, 0.12, 0.3);
        vfx.spawnShockwave({ x: t0.x, y: 0, z: t0.z }, 3.4, 0x4ade80, 0.5, 2.4);
      } else if (slot === 'skillQ') {
        this.hero.triggerRecoil();
        audio.playHealChime();
        vfx.spawnPersistentZone({ x: 0, y: 0, z: -4.2 }, 4.8, 0xfbbf24, 2.6);
      } else {
        audio.playUltimateActivate();
        vfx.spawnShockwave(this.hero.position, 8.5, 0xfde047, 0.75, 4.2);
        this.schedule(0.45, () => {
          audio.playHealChime();
          vfx.spawnShockwave(this.hero.position, 6.5, 0x4ade80, 0.55);
        });
      }
    }
    // === 10. 律動 ===
    else if (id === 'pulse') {
      if (slot === 'primary') {
        this.hero.triggerRecoil();
        audio.playSonicPulse();
        vfx.spawnMusicFanWave(this.hero.position, 0, 9.5);
      } else if (slot === 'secondary') {
        this.hero.triggerRecoil();
        audio.playHealChime();
        vfx.spawnShockwave(this.hero.position, 8.2, 0x4ade80, 0.6, 2.5);
        vfx.spawnShockwave(this.hero.position, 5.4, 0x38bdf8, 0.45, 1.8);
        vfx.spawnShockwave(this.hero.position, 3.0, 0xfde047, 0.35, 1.2);
      } else if (slot === 'skillQ') {
        this.hero.triggerRecoil();
        audio.playSonicPulse();
        vfx.spawnRisingSoundWave(this.hero.position, 0, 8.5, 0x4ade80);
        this.hitTarget(0, -1.8, 1.4);
        this.hitTarget(1, -1.5, 1.4);
        this.hitTarget(2, -1.5, 1.4);
      } else {
        audio.playUltimateActivate();
        this.hero.pulseFieldTimer = 2.6;
        for (let i = 0; i < 4; i++) {
          this.schedule(i * 0.55, () => {
            vfx.spawnShockwave(this.hero.position, 8.2, 0x4ade80, 0.5, i === 0 ? 3.5 : 0);
            vfx.spawnShockwave(this.hero.position, 4.8, 0xfde047, 0.35);
          });
        }
      }
    }

    return `正在演示：${cfg.name} · [${sk.key}] ${sk.name}`;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera): void {
    // 1. 觸發排程中的分段技能特效
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      this.scheduled[i].delay -= dt;
      if (this.scheduled[i].delay <= 0) {
        const fn = this.scheduled[i].run;
        this.scheduled.splice(i, 1);
        fn();
      }
    }

    // 2. 英雄演示位移物理彈回底座中心
    if (this.shieldDemoTimer > 0) {
      this.shieldDemoTimer -= dt;
      if (this.shieldDemoTimer <= 0) this.hero.shieldActive = false;
    }
    this.hero.recoilAnim = Math.max(0, this.hero.recoilAnim - dt * 6.5);
    this.hero.swingAnim = Math.max(0, this.hero.swingAnim - dt * 4.0);
    this.hero.shieldHitFlash = Math.max(0, this.hero.shieldHitFlash - dt * 6.0);
    if (this.hero.stealthTimer > 0) {
      this.hero.stealthTimer = Math.max(0, this.hero.stealthTimer - dt);
    }
    if (this.hero.pulseFieldTimer > 0) {
      this.hero.pulseFieldTimer = Math.max(0, this.hero.pulseFieldTimer - dt);
    }
    if (this.hero.voltOrbTimer > 0) {
      this.hero.voltOrbTimer = Math.max(0, this.hero.voltOrbTimer - dt);
    }

    this.heroAnimVel.y -= 24.0 * dt;
    this.heroAnimOffset.x += this.heroAnimVel.x * dt;
    this.heroAnimOffset.y += this.heroAnimVel.y * dt;
    this.heroAnimOffset.z += this.heroAnimVel.z * dt;
    if (this.heroAnimOffset.y < 0) {
      this.heroAnimOffset.y = 0;
      this.heroAnimVel.y = 0;
    }
    // 阻尼與平滑歸位
    const damp = Math.exp(-6.5 * dt);
    this.heroAnimVel.x *= damp;
    this.heroAnimVel.z *= damp;
    const returnBlend = 1 - Math.exp(-3.8 * dt);
    this.heroAnimOffset.x += (0 - this.heroAnimOffset.x) * returnBlend;
    this.heroAnimOffset.z += (0 - this.heroAnimOffset.z) * returnBlend;

    this.hero.position = {
      x: this.heroBasePos.x + this.heroAnimOffset.x,
      y: this.heroBasePos.y + this.heroAnimOffset.y,
      z: this.heroBasePos.z + this.heroAnimOffset.z,
    };
    this.hero.velocity = { ...this.heroAnimVel };
    this.hero.grounded = this.heroAnimOffset.y <= 0.02;
    this.hero.syncVisual(dt);

    // 3. 更新 3 座全息標靶（受擊閃白、擊退彈回、頭頂旋轉暈眩星星）
    const targetReturn = 1 - Math.exp(-5.0 * dt);
    for (const t of this.targets) {
      t.offsetPos.x += (0 - t.offsetPos.x) * targetReturn;
      t.offsetPos.z += (0 - t.offsetPos.z) * targetReturn;
      t.group.position.set(
        t.basePos.x + t.offsetPos.x,
        t.basePos.y,
        t.basePos.z + t.offsetPos.z
      );

      if (t.hitFlash > 0) {
        t.hitFlash = Math.max(0, t.hitFlash - dt);
        t.bodyMat.color.setHex(0xffffff);
        t.bodyMat.emissive.setHex(0xffffff);
        t.bodyMat.emissiveIntensity = 1.1;
      } else {
        t.bodyMat.color.setHex(0xe11d48);
        t.bodyMat.emissive.setHex(0xbe123c);
        t.bodyMat.emissiveIntensity = 0.55;
      }

      if (t.stunTimer > 0) {
        t.stunTimer = Math.max(0, t.stunTimer - dt);
        t.stunStars.visible = true;
        t.stunStars.rotation.y += dt * 5.2;
      } else {
        t.stunStars.visible = false;
      }
    }

    // 4. 更新展示台攝影機（閒置 4 秒後緩慢優雅旋轉，滑鼠拖曳立刻跟手）
    if (this.autoRotateTimer > 0) {
      this.autoRotateTimer -= dt;
    } else {
      this.orbitYaw += dt * 0.16;
    }

    if (Math.abs(camera.fov - 50) > 0.1) {
      camera.fov = 50;
      camera.updateProjectionMatrix();
    }
    const lookCenter = new THREE.Vector3(0, 1.55, -0.7);
    const horiz = Math.cos(this.orbitPitch) * this.orbitDist;
    camera.position.set(
      lookCenter.x + Math.sin(this.orbitYaw) * horiz,
      lookCenter.y + Math.sin(this.orbitPitch) * this.orbitDist + 0.9,
      lookCenter.z + Math.cos(this.orbitYaw) * horiz
    );
    camera.lookAt(lookCenter);
  }
}

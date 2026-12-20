import * as THREE from 'three';
import { ViewmodelState } from '../engine/FirstPersonViewmodel';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { UnitCommand } from '../game/types/Command';
import {
  CombatTarget,
  EnergyShieldVolume,
  HERO_CONFIGS,
  HeroConfig,
  HeroId,
} from '../game/types/HeroTypes';
import { cloneVec3, Team, Vec3 } from '../game/types/Team';
import { buildHeroCharacterRig } from './HeroRigBuilder';

export interface DamageDirectionEntry {
  sourcePos: Vec3;
  age: number;
  duration: number;
}

export interface HeroHudSnapshot {
  heroId: HeroId;
  config: HeroConfig;
  facingYaw: number;
  recentDamageSources: ReadonlyArray<DamageDirectionEntry>;
  hp: number;
  maxHp: number;
  tempShieldHp: number;
  damageBuffRemaining: number;
  level: number;
  xp: number;
  xpToNext: number;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  reloadProgress: number;
  sniperCharge: number;
  overdriveRemaining: number;
  shieldHp: number;
  maxShield: number;
  shieldActive: boolean;
  shieldBrokenTimer: number;
  stealthRemaining: number;
  speedBuffRemaining: number;
  stunRemaining: number;
  freezeRemaining: number;
  ccImmuneRemaining: number;
  lockedByHawkeyeRemaining: number;
  deadeyeRemaining: number;
  deadeyeLockCount: number;
  deadeyeLockedIds: string[];
  shadowCloneRemaining: number;
  blazeRocketActive: boolean;
  voltOrbActive: boolean;
  titanSlamCharging: boolean;
  qCharges: number;
  qMaxCharges: number;
  qRechargeProgress: number;
  ultBannerTimer: number;
  ultBannerName: string;
  ultBannerColor: string;
  ultActiveAuraTimer: number;
  cooldowns: {
    primary: number;
    secondary: number;
    skillQ: number;
    skillE: number;
  };
  maxCooldowns: {
    primary: number;
    secondary: number;
    skillQ: number;
    skillE: number;
  };
  hitFlashTimer: number;
}

const XP_THRESHOLDS = [0, 120, 260, 440, 680]; // Lv.1 -> 2 -> 3 -> 4 -> 5

/**
 * 五大首發英雄共用實體（玩家第一人稱與 5v5 AI 人機完全共用此類別與 UnitCommand 管線）
 */
export class Hero implements CombatTarget {
  public readonly id: string;
  public readonly team: Team;
  public readonly targetKind = 'hero' as const;
  public readonly isLocalFirstPerson: boolean;
  public readonly radius = 0.58;
  public readonly height = 1.98;

  public heroId: HeroId;
  public config: HeroConfig;
  public label: string;
  public playerName: string | null = null;
  public isHuman = false;
  public pingMs: number | null = null;

  public position: Vec3;
  public velocity: Vec3 = { x: 0, y: 0, z: 0 };
  public facingYaw = 0;
  public grounded = true;
  public onHighGround = false;

  public hp: number;
  public maxHp: number;
  public tempShieldHp = 0;
  public tempShieldTimer = 0;
  public damageBuffTimer = 0;
  public hotHealTimer = 0;
  public hotHealPerSec = 0;
  private hotHealSourceHero: Hero | null = null;
  public freezeTimer = 0;
  public ccImmuneTimer = 0;
  public invulnerableTimer = 0;
  public lockedByHawkeyeTimer = 0;
  public alive = true;
  public respawnTimer = 0;
  public respawnDuration = 6.0;
  public deathElapsed = 0;
  public lastKilledById: string | null = null;
  public recentDamageSources: DamageDirectionEntry[] = [];
  public stunTimer = 0;
  public slowTimer = 0;
  public slowFactor = 1;
  public speedBuffTimer = 0;
  public jumpPadCooldown = 0;
  public lastDamagedById: string | null = null;

  // 局內等級成長（Lv.1 ~ Lv.5）與完整 6 欄戰績統計
  public level = 1;
  public xp = 0;
  public kills = 0;
  public deaths = 0;
  public assists = 0;
  public damageDealt = 0;
  public damageTaken = 0;
  public healingDone = 0;
  public readonly recentDamagers = new Map<string, number>();
  public readonly recentHelpers = new Map<string, number>();

  // 獨立按鍵邊緣追蹤（讓全場 10 名英雄互不干擾）
  public prevQ = false;
  public prevE = false;
  public prevSecondary = false;

  // 技能冷卻與充能層數（雷鳴 Q 疊層預備）
  public cdPrimary = 0;
  public cdSecondary = 0;
  public cdQ = 0;
  public cdE = 0;
  public qCharges = 1;
  public qMaxCharges = 1;
  public qRechargeTimer = 0;

  // 鷹眼（左輪射手：6 發左輪＋右鍵快速清空彈匣＋E 站立 3 秒死眼鎖定）
  public ammo = 6;
  public maxAmmo = 6;
  public reloadTimer = 0;
  public isAimingAds = false;
  public overdriveTimer = 0;
  public fanHammerActive = false;
  public deadeyeTimer = 0;
  public deadeyeLockedIds = new Set<string>();
  public rollTimer = 0;
  private rollDir: Vec3 = { x: 0, y: 0, z: -1 };

  // 鐵壁（坦克）
  public shieldHp = 800;
  public maxShield = 800;
  public shieldActive = false;
  public shieldRegenDelay = 0;
  public shieldBrokenTimer = 0;
  public chargeTimer = 0;
  public chargeHitIds = new Set<string>();
  public slamPending = false;
  public slamTimer = 0;

  // 星語（法師）
  public mageAimingSecondary = false;
  public mageAimingQ = false;
  public mageAimingE = false;

  // 影刃（刺客：E 8 秒影分身回溯）
  public stealthTimer = 0;
  public shadowDashTimer = 0;
  public shadowDashDir: Vec3 = { x: 0, y: 0, z: -1 };
  public shadowDashHitIds = new Set<string>();
  public bladeDanceTimer = 0;
  public bladeDanceTickTimer = 0;
  public shadowCloneTimer = 0;
  public shadowClonePos: Vec3 | null = null;
  public shadowCloneHp = 0;
  public justRecalledFromClone = false;

  // 晨光（純治療輔助：左鍵牽引治療光束）
  public dawnAimingQ = false;
  public healBeamTargetId: string | null = null;

  // 新增 5 位擴充英雄重製專屬狀態（赤焰火箭筒、泰坦蓄力震地、雷鳴無敵黑雷球、霜牙標記＋4秒侵蝕冰凍、律動音符免控光環）
  public blazeUltTimer = 0;
  public blazeRocketMode = false;
  public titanDomeTimer = 0;
  public titanDomePos: Vec3 = { x: 0, y: 0, z: 0 };
  public titanSlamChargeTimer = 0;
  public voltStormTimer = 0;
  public voltStormTickTimer = 0;
  public voltOrbTimer = 0;
  public frostfangUltTimer = 0;
  public frostfangGrappleTimer = 0;
  public frostfangGrappleDir: Vec3 = { x: 0, y: 0, z: -1 };
  public frostfangGrappleHitIds = new Set<string>();
  public frostMarkTimer = 0;
  public frostMarkOwnerId: string | null = null;
  public frostCurseTimer = 0;
  public frostCurseTickTimer = 0;
  public frostCurseOwnerId: string | null = null;
  public pulseFieldTimer = 0;
  public pulseFieldTickTimer = 0;
  public musicBuffTimer = 0;

  // 動畫、大招螢幕特效與震動回饋
  public hitFlashTimer = 0;
  public shieldHitFlash = 0;
  public recoilAnim = 0;
  public swingAnim = 0;
  public swingSide = 1;
  public ultBannerTimer = 0;
  public ultBannerName = '';
  public ultBannerColor = '#38bdf8';
  public ultActiveAuraTimer = 0;
  public cameraShakeTimer = 0;
  public cameraShakeIntensity = 1.0;

  public readonly mesh = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private rigGroup = new THREE.Group();
  private upperBodyGroup = new THREE.Group();
  private leftLegPivot: THREE.Group | null = null;
  private rightLegPivot: THREE.Group | null = null;
  private leftArmPivot: THREE.Group | null = null;
  private rightArmPivot: THREE.Group | null = null;
  private backOrnament: THREE.Object3D | null = null;
  private stunStarsGroup: THREE.Group | null = null;
  private freezeCageMesh: THREE.Mesh | null = null;
  private frostMarkGroup: THREE.Group | null = null;
  private musicNotesGroup: THREE.Group | null = null;
  private voltOrbGroup: THREE.Group | null = null;
  private shieldVisual: THREE.Group | null = null;
  private shieldPanelMat: THREE.MeshStandardMaterial | null = null;
  private torsoMat: THREE.MeshStandardMaterial | null = null;
  private baseBodyHex = 0x2563eb;
  private animPhase = Math.random() * Math.PI * 2;

  private readonly jumpSpeed = 10.6;
  private readonly gravity = 26.0;
  private readonly groundAccel = 70.0;
  private readonly airAccel = 24.0;

  constructor(
    id: string,
    team: Team,
    heroId: HeroId,
    spawnPoint: Vec3,
    isLocalFirstPerson = false
  ) {
    this.id = id;
    this.team = team;
    this.isLocalFirstPerson = isLocalFirstPerson;
    this.heroId = heroId;
    this.config = HERO_CONFIGS[heroId];
    this.label = `${this.config.name}`;
    this.position = cloneVec3(spawnPoint);
    this.hp = this.config.maxHp;
    this.maxHp = this.config.maxHp;

    this.mesh.add(this.bodyGroup);
    this.mesh.visible = !isLocalFirstPerson;
    this.applyHeroConfig(heroId);
    this.syncVisual(0);
  }

  public switchHero(nextHeroId: HeroId): void {
    const keepLevel = this.level;
    const keepXp = this.xp;
    this.applyHeroConfig(nextHeroId);
    this.level = keepLevel;
    this.xp = keepXp;
    this.recalcLevelStats(true);
  }

  public resetForNewRound(spawnPoint: Vec3, keepLevel = true): void {
    const savedLevel = this.level;
    const savedXp = this.xp;
    const savedKills = this.kills;
    const savedDeaths = this.deaths;
    const savedAssists = this.assists;
    const savedDmgDealt = this.damageDealt;
    const savedDmgTaken = this.damageTaken;
    const savedHeal = this.healingDone;

    this.applyHeroConfig(this.heroId);
    if (keepLevel) {
      this.level = savedLevel;
      this.xp = savedXp;
      this.recalcLevelStats(true);
    } else {
      this.level = 1;
      this.xp = 0;
    }
    this.kills = savedKills;
    this.deaths = savedDeaths;
    this.assists = savedAssists;
    this.damageDealt = savedDmgDealt;
    this.damageTaken = savedDmgTaken;
    this.healingDone = savedHeal;
    this.recentDamagers.clear();
    this.recentHelpers.clear();
    this.hotHealSourceHero = null;
    this.respawnAt(spawnPoint);
  }

  public resetForNewMatch(spawnPoint: Vec3): void {
    this.level = 1;
    this.xp = 0;
    this.kills = 0;
    this.deaths = 0;
    this.assists = 0;
    this.damageDealt = 0;
    this.damageTaken = 0;
    this.healingDone = 0;
    this.recentDamagers.clear();
    this.recentHelpers.clear();
    this.hotHealSourceHero = null;
    this.applyHeroConfig(this.heroId);
    this.respawnAt(spawnPoint);
  }

  public getDamageMultiplier(): number {
    const levelMult = 1 + (this.level - 1) * 0.12;
    const buffMult = this.damageBuffTimer > 0 ? 1.35 : 1.0;
    return levelMult * buffMult;
  }

  public getXpToNextLevel(): number {
    if (this.level >= 5) return 0;
    return XP_THRESHOLDS[this.level];
  }

  /**
   * 獲得經驗值；若升級回傳 true（自動提升血量上限並回復額外血量！）
   */
  public addXp(amount: number): boolean {
    if (this.level >= 5 || amount <= 0) return false;
    this.xp += amount;
    let leveledUp = false;
    while (this.level < 5 && this.xp >= XP_THRESHOLDS[this.level]) {
      this.xp -= XP_THRESHOLDS[this.level];
      this.level += 1;
      leveledUp = true;
      this.recalcLevelStats(false);
    }
    if (this.level >= 5) this.xp = 0;
    return leveledUp;
  }

  private getRoleShortTag(): string {
    if (this.config.roleGroup === 'marksman') return '射手';
    if (this.config.roleGroup === 'tank') return '坦克';
    if (this.config.roleGroup === 'mage') return '法師';
    if (this.config.roleGroup === 'assassin') return '刺客';
    return '輔助';
  }

  public setPlayerIdentity(name: string | null, isHuman: boolean): void {
    this.playerName = name;
    this.isHuman = isHuman;
    this.refreshLabel();
  }

  public refreshLabel(): void {
    if (this.playerName) {
      this.label = `${this.playerName} · Lv.${this.level} ${this.config.name}`;
    } else {
      this.label = `[${this.getRoleShortTag()}] Lv.${this.level} ${this.config.name}`;
    }
  }

  private recalcLevelStats(fullHeal: boolean): void {
    const prevMax = this.maxHp;
    const nextMax = Math.round(this.config.maxHp * (1 + (this.level - 1) * 0.12));
    this.maxHp = nextMax;
    if (fullHeal) {
      this.hp = nextMax;
    } else if (this.alive) {
      this.hp = Math.min(nextMax, this.hp + Math.max(0, nextMax - prevMax) + 60);
    }
    this.refreshLabel();
  }

  public addCameraShake(duration: number, intensity: number): void {
    if (duration <= 0 || intensity <= 0) return;
    if (intensity >= this.cameraShakeIntensity || this.cameraShakeTimer <= 0.02) {
      this.cameraShakeIntensity = Math.min(2.8, intensity);
    }
    this.cameraShakeTimer = Math.max(this.cameraShakeTimer, duration);
  }

  /**
   * 依受到的傷害占最大血量比例觸發動態畫面震動（傷害越大越震撼！）
   */
  public triggerDamageShake(damage: number): void {
    if (damage <= 0) return;
    const ratio = Math.min(1, damage / Math.max(1, this.maxHp));
    const intensity = Math.min(2.8, 0.45 + ratio * 5.2);
    const duration = Math.min(0.42, 0.1 + ratio * 0.65);
    this.addCameraShake(duration, intensity);
  }

  public recordHelper(helperId: string): void {
    if (!helperId || helperId === this.id) return;
    this.recentHelpers.set(helperId, 8.0);
  }

  public triggerUltimateFx(bannerTitle: string, auraDuration: number): void {
    this.ultBannerName = bannerTitle;
    this.ultBannerColor = this.config.accentColor;
    this.ultBannerTimer = 2.0;
    this.ultActiveAuraTimer = Math.max(this.ultActiveAuraTimer, auraDuration);
    this.addCameraShake(0.45, 1.15);
  }

  private applyHeroConfig(heroId: HeroId): void {
    this.heroId = heroId;
    this.config = HERO_CONFIGS[heroId];
    this.maxHp = this.config.maxHp;
    this.hp = this.config.maxHp;
    this.alive = true;
    this.respawnTimer = 0;
    this.refreshLabel();

    this.cdPrimary = 0;
    this.cdSecondary = 0;
    this.cdQ = 0;
    this.cdE = 0;
    this.prevQ = false;
    this.prevE = false;
    this.prevSecondary = false;

    this.maxAmmo = this.config.maxAmmo ?? 6;
    this.ammo = this.maxAmmo;
    this.reloadTimer = 0;
    this.isAimingAds = false;
    this.overdriveTimer = 0;
    this.fanHammerActive = false;
    this.deadeyeTimer = 0;
    this.deadeyeLockedIds.clear();
    this.rollTimer = 0;
    this.qMaxCharges = heroId === 'volt' ? 3 : 1;
    this.qCharges = this.qMaxCharges;
    this.qRechargeTimer = 0;

    this.maxShield = this.config.maxShield ?? 800;
    this.shieldHp = this.maxShield;
    this.shieldActive = false;
    this.shieldRegenDelay = 0;
    this.shieldBrokenTimer = 0;
    this.chargeTimer = 0;
    this.slamPending = false;
    this.slamTimer = 0;

    this.mageAimingSecondary = false;
    this.mageAimingQ = false;
    this.mageAimingE = false;

    this.stealthTimer = 0;
    this.shadowDashTimer = 0;
    this.bladeDanceTimer = 0;
    this.shadowCloneTimer = 0;
    this.shadowClonePos = null;
    this.shadowCloneHp = 0;
    this.justRecalledFromClone = false;
    this.dawnAimingQ = false;
    this.healBeamTargetId = null;
    this.blazeUltTimer = 0;
    this.blazeRocketMode = false;
    this.titanDomeTimer = 0;
    this.titanSlamChargeTimer = 0;
    this.voltStormTimer = 0;
    this.voltOrbTimer = 0;
    this.frostfangUltTimer = 0;
    this.frostfangGrappleTimer = 0;
    this.frostMarkTimer = 0;
    this.frostMarkOwnerId = null;
    this.frostCurseTimer = 0;
    this.frostCurseTickTimer = 0;
    this.frostCurseOwnerId = null;
    this.pulseFieldTimer = 0;
    this.musicBuffTimer = 0;
    this.tempShieldHp = 0;
    this.tempShieldTimer = 0;
    this.damageBuffTimer = 0;
    this.hotHealTimer = 0;
    this.hotHealPerSec = 0;
    this.hotHealSourceHero = null;
    this.freezeTimer = 0;
    this.ccImmuneTimer = 0;
    this.invulnerableTimer = 0;
    this.lockedByHawkeyeTimer = 0;
    this.speedBuffTimer = 0;
    this.recoilAnim = 0;
    this.swingAnim = 0;
    this.ultBannerTimer = 0;
    this.ultActiveAuraTimer = 0;
    this.cameraShakeTimer = 0;
    this.cameraShakeIntensity = 1.0;

    this.rebuildVisualRig();
  }

  public getWeaponMuzzleWorldPos(): Vec3 {
    const forwardX = -Math.sin(this.facingYaw);
    const forwardZ = -Math.cos(this.facingYaw);
    const rightX = Math.cos(this.facingYaw);
    const rightZ = -Math.sin(this.facingYaw);

    return {
      x: this.position.x + forwardX * 0.9 + rightX * 0.32,
      y: this.position.y + 1.48,
      z: this.position.z + forwardZ * 0.9 + rightZ * 0.32,
    };
  }

  public getEnergyShieldVolume(): EnergyShieldVolume | null {
    if (!this.config.hasEnergyShield || !this.shieldActive || !this.alive) return null;

    const forwardX = -Math.sin(this.facingYaw);
    const forwardZ = -Math.cos(this.facingYaw);
    const rightX = Math.cos(this.facingYaw);
    const rightZ = -Math.sin(this.facingYaw);

    const center: Vec3 = {
      x: this.position.x + forwardX * 1.65,
      y: this.position.y + 1.55,
      z: this.position.z + forwardZ * 1.65,
    };

    return {
      ownerId: this.id,
      team: this.team,
      active: this.shieldActive && this.shieldHp > 0,
      center,
      normal: { x: forwardX, y: 0, z: forwardZ },
      right: { x: rightX, y: 0, z: rightZ },
      halfWidth: this.heroId === 'titan' ? 2.1 : 2.4,
      halfHeight: 1.6,
      absorbDamage: (amount: number): boolean => this.absorbFrontShieldDamage(amount),
    };
  }

  private absorbFrontShieldDamage(amount: number): boolean {
    if (!this.config.hasEnergyShield || !this.shieldActive || this.shieldHp <= 0) return false;
    const blocked = Math.min(this.shieldHp, Math.round(amount));
    this.shieldHp = Math.max(0, this.shieldHp - amount);
    this.damageTaken += Math.max(0, blocked);
    this.shieldRegenDelay = 2.0;
    this.shieldHitFlash = 1.0;
    // 泰坦磁能偏轉盾：吸收傷害的 25% 轉為自身回血！
    if (this.heroId === 'titan' && amount > 0) {
      const healed = this.heal(Math.round(amount * 0.25));
      this.healingDone += healed;
    }
    if (this.shieldHp <= 0) {
      this.shieldActive = false;
      this.shieldBrokenTimer = 4.0;
    }
    return true;
  }

  /**
   * 坦克正面全向格擋判定：只要攻擊來源位於盾牌前方約 155° 扇形內，無論近戰揮砍、突襲、衝鋒或範圍衝擊皆由能量盾全額擋下！
   */
  public tryBlockFrontAttack(damage: number, sourcePos: Vec3): { blocked: boolean; absorbed: number } {
    if (!this.alive || !this.config.hasEnergyShield || !this.shieldActive || this.shieldHp <= 0) {
      return { blocked: false, absorbed: 0 };
    }
    const dx = sourcePos.x - this.position.x;
    const dz = sourcePos.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const fx = -Math.sin(this.facingYaw);
    const fz = -Math.cos(this.facingYaw);
    const inFront = dist < 0.25 || (dx / dist) * fx + (dz / dist) * fz >= 0.2;
    if (!inFront) {
      return { blocked: false, absorbed: 0 };
    }
    const absorbed = Math.max(1, Math.round(damage));
    this.absorbFrontShieldDamage(absorbed);
    return { blocked: true, absorbed };
  }

  public startFrostfangGrapple(aimYaw: number): void {
    this.facingYaw = aimYaw;
    this.frostfangGrappleDir = { x: -Math.sin(aimYaw), y: 0, z: -Math.cos(aimYaw) };
    this.frostfangGrappleTimer = 0.32;
    this.frostfangGrappleHitIds.clear();
  }

  public addTempShield(amount: number, duration: number): void {
    if (!this.alive || amount <= 0) return;
    this.tempShieldHp = Math.max(this.tempShieldHp, Math.round(amount));
    this.tempShieldTimer = Math.max(this.tempShieldTimer, duration);
  }

  public applyDamageBuff(duration: number): void {
    if (!this.alive) return;
    this.damageBuffTimer = Math.max(this.damageBuffTimer, duration);
  }

  public startRoll(cmd: UnitCommand): void {
    const fx = -Math.sin(cmd.aimYaw);
    const fz = -Math.cos(cmd.aimYaw);
    const rx = Math.cos(cmd.aimYaw);
    const rz = -Math.sin(cmd.aimYaw);

    let dx = fx * cmd.moveForward + rx * cmd.moveRight;
    let dz = fz * cmd.moveForward + rz * cmd.moveRight;
    const mag = Math.hypot(dx, dz);
    if (mag < 0.1) {
      dx = fx;
      dz = fz;
    } else {
      dx /= mag;
      dz /= mag;
    }

    this.rollDir = { x: dx, y: 0, z: dz };
    this.rollTimer = 0.28;
    this.ammo = this.maxAmmo;
    this.reloadTimer = 0;
  }

  public startTankCharge(aimYaw: number): void {
    this.facingYaw = aimYaw;
    this.chargeTimer = 0.62;
    this.chargeHitIds.clear();
    this.shieldActive = false;
  }

  public startTankSlam(): void {
    this.slamPending = true;
    this.slamTimer = 0.42;
    this.velocity.y = 9.8;
    this.grounded = false;
    this.shieldActive = false;
  }

  public startShadowDash(aimYaw: number): void {
    this.facingYaw = aimYaw;
    this.shadowDashDir = { x: -Math.sin(aimYaw), y: 0, z: -Math.cos(aimYaw) };
    this.shadowDashTimer = 0.28;
    this.shadowDashHitIds.clear();
    this.triggerMeleeSwing();
  }

  public triggerRecoil(): void {
    this.recoilAnim = 1.0;
  }

  public triggerMeleeSwing(): void {
    this.swingAnim = 1.0;
    this.swingSide *= -1;
  }

  public recordDamageFrom(sourcePos: Vec3): void {
    this.recentDamageSources.push({
      sourcePos: { ...sourcePos },
      age: 0,
      duration: 0.9,
    });
    if (this.recentDamageSources.length > 5) {
      this.recentDamageSources.shift();
    }
  }

  public tickDamageIndicators(dt: number): void {
    for (let i = this.recentDamageSources.length - 1; i >= 0; i--) {
      this.recentDamageSources[i].age += dt;
      if (this.recentDamageSources[i].age >= this.recentDamageSources[i].duration) {
        this.recentDamageSources.splice(i, 1);
      }
    }
  }

  public applyHotHeal(perSec: number, duration: number, sourceHero?: Hero): void {
    if (!this.alive || perSec <= 0 || duration <= 0) return;
    this.hotHealPerSec = Math.max(this.hotHealPerSec, perSec);
    this.hotHealTimer = Math.max(this.hotHealTimer, duration);
    if (sourceHero) {
      this.hotHealSourceHero = sourceHero;
      this.recordHelper(sourceHero.id);
    }
  }

  public applyFreeze(duration: number): void {
    if (this.ccImmuneTimer > 0 || this.invulnerableTimer > 0) return;
    this.freezeTimer = Math.max(this.freezeTimer, duration);
    this.shieldActive = false;
    this.chargeTimer = 0;
    this.shadowDashTimer = 0;
    this.fanHammerActive = false;
  }

  public applyCcImmune(duration: number): void {
    this.ccImmuneTimer = Math.max(this.ccImmuneTimer, duration);
    // 立即解除暈眩、冰凍、緩速與擊飛！
    this.stunTimer = 0;
    this.freezeTimer = 0;
    this.slowTimer = 0;
    this.slowFactor = 1;
    if (this.velocity.y > 0) this.velocity.y = 0;
  }

  public takeDamage(amount: number, sourceId: string): number {
    if (!this.alive || amount <= 0 || this.invulnerableTimer > 0) return 0;
    let remaining = Math.round(amount);
    let shieldAbsorbed = 0;
    if (this.tempShieldHp > 0) {
      shieldAbsorbed = Math.min(this.tempShieldHp, remaining);
      this.tempShieldHp -= shieldAbsorbed;
      remaining -= shieldAbsorbed;
      if (this.tempShieldHp <= 0) this.tempShieldTimer = 0;
    }

    // 影刃 E 分身回溯判定：若 8 秒內分身仍在場且受到致命傷害，直接免死瞬移回分身並讀取當時血量！
    if (
      this.heroId === 'shadowblade' &&
      this.shadowCloneTimer > 0 &&
      this.shadowClonePos &&
      this.hp - remaining <= 0
    ) {
      this.damageTaken += Math.round(amount);
      this.position = cloneVec3(this.shadowClonePos);
      this.velocity = { x: 0, y: 0, z: 0 };
      this.hp = Math.max(Math.round(this.maxHp * 0.3), Math.min(this.maxHp, this.shadowCloneHp));
      this.shadowCloneTimer = 0;
      this.shadowClonePos = null;
      this.shadowCloneHp = 0;
      this.stunTimer = 0;
      this.freezeTimer = 0;
      this.slowTimer = 0;
      this.slowFactor = 1;
      this.hitFlashTimer = 0.25;
      this.triggerDamageShake(amount);
      this.justRecalledFromClone = true;
      return Math.round(amount);
    }

    const actual = Math.min(this.hp, remaining);
    this.hp = Math.max(0, this.hp - actual);
    const totalTaken = actual + shieldAbsorbed;
    this.damageTaken += totalTaken;
    if (sourceId && sourceId !== this.id) {
      this.recentDamagers.set(sourceId, 8.0);
    }
    this.lastDamagedById = sourceId;
    this.hitFlashTimer = 0.18;
    this.triggerDamageShake(totalTaken);
    if (this.hp <= 0) {
      this.alive = false;
      this.deaths += 1;
      this.respawnTimer = this.respawnDuration;
      this.deathElapsed = 0;
      this.lastKilledById = sourceId;
      this.shieldActive = false;
      this.isAimingAds = false;
      this.fanHammerActive = false;
      this.deadeyeTimer = 0;
      this.deadeyeLockedIds.clear();
      this.chargeTimer = 0;
      this.shadowDashTimer = 0;
      this.bladeDanceTimer = 0;
      this.shadowCloneTimer = 0;
      this.shadowClonePos = null;
      this.healBeamTargetId = null;
      this.stealthTimer = 0;
      this.blazeUltTimer = 0;
      this.blazeRocketMode = false;
      this.titanSlamChargeTimer = 0;
      this.voltStormTimer = 0;
      this.voltOrbTimer = 0;
      this.frostfangUltTimer = 0;
      this.frostfangGrappleTimer = 0;
      this.frostMarkTimer = 0;
      this.frostMarkOwnerId = null;
      this.frostCurseTimer = 0;
      this.frostCurseOwnerId = null;
      this.pulseFieldTimer = 0;
      this.musicBuffTimer = 0;
      this.tempShieldHp = 0;
      this.tempShieldTimer = 0;
      this.damageBuffTimer = 0;
      this.hotHealTimer = 0;
      this.hotHealSourceHero = null;
      this.freezeTimer = 0;
      this.ccImmuneTimer = 0;
      this.invulnerableTimer = 0;
      this.lockedByHawkeyeTimer = 0;
      this.ultActiveAuraTimer = 0;
    }
    return Math.round(amount);
  }

  public respawnAt(spawnPos: Vec3): void {
    this.position = cloneVec3(spawnPos);
    this.velocity = { x: 0, y: 0, z: 0 };
    this.hp = this.maxHp;
    this.alive = true;
    this.respawnTimer = 0;
    this.deathElapsed = 0;
    this.lastKilledById = null;
    this.recentDamageSources.length = 0;
    this.recentDamagers.clear();
    this.recentHelpers.clear();
    this.stunTimer = 0;
    this.slowTimer = 0;
    this.slowFactor = 1;
    this.ammo = this.maxAmmo;
    this.reloadTimer = 0;
    this.shieldHp = this.maxShield;
    this.shieldBrokenTimer = 0;
    this.shieldActive = false;
    this.cameraShakeTimer = 0;
    this.cameraShakeIntensity = 1.0;
  }

  public heal(amount: number): number {
    if (!this.alive || this.hp >= this.maxHp || amount <= 0) return 0;
    const actual = Math.min(this.maxHp - this.hp, Math.round(amount));
    this.hp += actual;
    return actual;
  }

  public applyKnockback(impulse: Vec3): void {
    if (this.ccImmuneTimer > 0 || this.invulnerableTimer > 0) return;
    this.velocity.x += impulse.x;
    this.velocity.y += impulse.y;
    this.velocity.z += impulse.z;
    if (impulse.y > 0.5) this.grounded = false;
  }

  public applyStun(duration: number): void {
    if (this.ccImmuneTimer > 0 || this.invulnerableTimer > 0) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
    this.shieldActive = false;
    this.chargeTimer = 0;
    this.shadowDashTimer = 0;
    this.fanHammerActive = false;
  }

  public applySlow(duration: number, factor: number): void {
    if (this.ccImmuneTimer > 0 || this.invulnerableTimer > 0) return;
    this.slowTimer = Math.max(this.slowTimer, duration);
    this.slowFactor = Math.min(this.slowFactor, factor);
  }

  public applySpeedBuff(duration: number): void {
    this.speedBuffTimer = Math.max(this.speedBuffTimer, duration);
  }

  public updateMovementAndTimers(
    cmd: UnitCommand,
    world: CollisionWorld,
    dt: number
  ): void {
    this.cdPrimary = Math.max(0, this.cdPrimary - dt);
    this.cdSecondary = Math.max(0, this.cdSecondary - dt);
    this.cdQ = Math.max(0, this.cdQ - dt);
    this.cdE = Math.max(0, this.cdE - dt);
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.shieldHitFlash = Math.max(0, this.shieldHitFlash - dt * 6.5);
    this.recoilAnim = Math.max(0, this.recoilAnim - dt * 7.5);
    this.swingAnim = Math.max(0, this.swingAnim - dt * 4.5);
    this.jumpPadCooldown = Math.max(0, this.jumpPadCooldown - dt);
    this.ultBannerTimer = Math.max(0, this.ultBannerTimer - dt);
    this.ultActiveAuraTimer = Math.max(0, this.ultActiveAuraTimer - dt);
    this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
    if (this.cameraShakeTimer <= 0) {
      this.cameraShakeIntensity = 1.0;
    }

    for (const [id, rem] of this.recentDamagers) {
      const next = rem - dt;
      if (next <= 0) this.recentDamagers.delete(id);
      else this.recentDamagers.set(id, next);
    }
    for (const [id, rem] of this.recentHelpers) {
      const next = rem - dt;
      if (next <= 0) this.recentHelpers.delete(id);
      else this.recentHelpers.set(id, next);
    }

    if (this.stunTimer > 0) this.stunTimer = Math.max(0, this.stunTimer - dt);
    if (this.freezeTimer > 0) this.freezeTimer = Math.max(0, this.freezeTimer - dt);
    if (this.ccImmuneTimer > 0) this.ccImmuneTimer = Math.max(0, this.ccImmuneTimer - dt);
    if (this.invulnerableTimer > 0) this.invulnerableTimer = Math.max(0, this.invulnerableTimer - dt);
    if (this.lockedByHawkeyeTimer > 0) this.lockedByHawkeyeTimer = Math.max(0, this.lockedByHawkeyeTimer - dt);
    if (this.shadowCloneTimer > 0) {
      this.shadowCloneTimer = Math.max(0, this.shadowCloneTimer - dt);
      if (this.shadowCloneTimer <= 0) {
        this.shadowClonePos = null;
        this.shadowCloneHp = 0;
      }
    }
    if (this.hotHealTimer > 0) {
      this.hotHealTimer = Math.max(0, this.hotHealTimer - dt);
      if (this.alive && this.hp < this.maxHp) {
        const healed = this.heal(this.hotHealPerSec * dt);
        if (healed > 0 && this.hotHealSourceHero) {
          this.hotHealSourceHero.healingDone += healed;
        }
      }
      if (this.hotHealTimer <= 0) {
        this.hotHealPerSec = 0;
        this.hotHealSourceHero = null;
      }
    }
    if (this.speedBuffTimer > 0) this.speedBuffTimer = Math.max(0, this.speedBuffTimer - dt);
    if (this.musicBuffTimer > 0) this.musicBuffTimer = Math.max(0, this.musicBuffTimer - dt);
    if (this.frostMarkTimer > 0) {
      this.frostMarkTimer = Math.max(0, this.frostMarkTimer - dt);
      if (this.frostMarkTimer <= 0) this.frostMarkOwnerId = null;
    }

    // 雷鳴 Q 技能多層充能（每 5 秒充能 1 次，最多疊 3 層！）
    if (this.qMaxCharges > 1 && this.qCharges < this.qMaxCharges) {
      this.qRechargeTimer -= dt;
      if (this.qRechargeTimer <= 0) {
        this.qCharges = Math.min(this.qMaxCharges, this.qCharges + 1);
        this.qRechargeTimer = this.qCharges < this.qMaxCharges ? 5.0 : 0;
      }
    }
    if (this.damageBuffTimer > 0) this.damageBuffTimer = Math.max(0, this.damageBuffTimer - dt);
    if (this.tempShieldTimer > 0) {
      this.tempShieldTimer = Math.max(0, this.tempShieldTimer - dt);
      if (this.tempShieldTimer <= 0) this.tempShieldHp = 0;
    }
    if (this.stealthTimer > 0) this.stealthTimer = Math.max(0, this.stealthTimer - dt);
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
      if (this.slowTimer <= 0) this.slowFactor = 1;
    }

    if (this.overdriveTimer > 0) {
      this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
      this.ammo = this.maxAmmo;
      this.reloadTimer = 0;
    }
    if (this.blazeUltTimer > 0) {
      this.blazeUltTimer = Math.max(0, this.blazeUltTimer - dt);
      this.ammo = this.maxAmmo;
      this.reloadTimer = 0;
    }
    if (this.titanDomeTimer > 0) {
      this.titanDomeTimer = Math.max(0, this.titanDomeTimer - dt);
    }
    if (this.frostfangUltTimer > 0) {
      this.frostfangUltTimer = Math.max(0, this.frostfangUltTimer - dt);
    }
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.ammo = this.maxAmmo;
      }
    }

    if (this.config.hasEnergyShield) {
      if (this.shieldBrokenTimer > 0) {
        this.shieldBrokenTimer = Math.max(0, this.shieldBrokenTimer - dt);
        if (this.shieldBrokenTimer <= 0) {
          this.shieldHp = this.maxShield * 0.35;
        }
      } else if (!this.shieldActive) {
        if (this.shieldRegenDelay > 0) {
          this.shieldRegenDelay = Math.max(0, this.shieldRegenDelay - dt);
        } else if (this.shieldHp < this.maxShield) {
          this.shieldHp = Math.min(this.maxShield, this.shieldHp + 165 * dt);
        }
      }
    }

    const forwardX = -Math.sin(cmd.aimYaw);
    const forwardZ = -Math.cos(cmd.aimYaw);
    const rightX = Math.cos(cmd.aimYaw);
    const rightZ = -Math.sin(cmd.aimYaw);

    let desiredVx = 0;
    let desiredVz = 0;
    let overrideAccel = false;

    if (this.stunTimer > 0 || this.freezeTimer > 0 || this.deadeyeTimer > 0) {
      // 暈眩、冰凍或鷹眼 E 死眼鎖定 3 秒期間：原地站住不可移動！
      desiredVx = 0;
      desiredVz = 0;
    } else if (this.rollTimer > 0) {
      this.rollTimer = Math.max(0, this.rollTimer - dt);
      desiredVx = this.rollDir.x * 16.5;
      desiredVz = this.rollDir.z * 16.5;
      overrideAccel = true;
    } else if (this.chargeTimer > 0) {
      this.chargeTimer = Math.max(0, this.chargeTimer - dt);
      desiredVx = -Math.sin(this.facingYaw) * 18.0;
      desiredVz = -Math.cos(this.facingYaw) * 18.0;
      overrideAccel = true;
    } else if (this.shadowDashTimer > 0) {
      this.shadowDashTimer = Math.max(0, this.shadowDashTimer - dt);
      desiredVx = this.shadowDashDir.x * 26.0;
      desiredVz = this.shadowDashDir.z * 26.0;
      overrideAccel = true;
    } else if (this.frostfangGrappleTimer > 0) {
      this.frostfangGrappleTimer = Math.max(0, this.frostfangGrappleTimer - dt);
      desiredVx = this.frostfangGrappleDir.x * 28.0;
      desiredVz = this.frostfangGrappleDir.z * 28.0;
      overrideAccel = true;
    } else {
      let speedMult = this.slowFactor;
      if (this.shieldActive) speedMult *= 0.65;
      if (this.isAimingAds) speedMult *= 0.68;
      if (this.titanSlamChargeTimer > 0) speedMult *= 0.35;
      if (this.stealthTimer > 0) speedMult *= 1.45;
      if (this.voltOrbTimer > 0) speedMult *= 1.95;
      if (this.frostfangUltTimer > 0) speedMult *= 1.3;
      if (this.speedBuffTimer > 0 || this.musicBuffTimer > 0) speedMult *= 1.28;
      // 面向前方往後倒退走：純後退套用 0.78× 移速（斜後退約 0.85×），拉打與近戰追擊手感更真實！
      if (cmd.moveForward < 0) {
        const backRatio = Math.min(1, -cmd.moveForward);
        speedMult *= 1 - 0.22 * backRatio;
      }

      const effectiveSpeed = this.config.moveSpeed * speedMult;
      desiredVx = (forwardX * cmd.moveForward + rightX * cmd.moveRight) * effectiveSpeed;
      desiredVz = (forwardZ * cmd.moveForward + rightZ * cmd.moveRight) * effectiveSpeed;
    }

    if (overrideAccel) {
      this.velocity.x = desiredVx;
      this.velocity.z = desiredVz;
    } else {
      const accel = this.grounded ? this.groundAccel : this.airAccel;
      const maxDeltaV = accel * dt;
      const dvx = desiredVx - this.velocity.x;
      const dvz = desiredVz - this.velocity.z;
      const dvLen = Math.hypot(dvx, dvz);
      if (dvLen <= maxDeltaV) {
        this.velocity.x = desiredVx;
        this.velocity.z = desiredVz;
      } else if (dvLen > 1e-6) {
        this.velocity.x += (dvx / dvLen) * maxDeltaV;
        this.velocity.z += (dvz / dvLen) * maxDeltaV;
      }
    }

    if (
      cmd.jump &&
      this.grounded &&
      this.stunTimer <= 0 &&
      this.freezeTimer <= 0 &&
      this.deadeyeTimer <= 0 &&
      this.chargeTimer <= 0
    ) {
      this.velocity.y = this.jumpSpeed;
      this.grounded = false;
    }
    this.velocity.y -= this.gravity * dt;

    const result = world.moveCharacter(
      this.position,
      this.velocity,
      dt,
      this.radius,
      this.height,
      this.grounded
    );
    this.position = result.position;
    this.velocity = result.velocity;
    this.grounded = result.grounded;
    this.onHighGround = result.onHighGround;

    if (this.stunTimer <= 0 && this.freezeTimer <= 0) {
      this.facingYaw = cmd.aimYaw;
    }
  }

  /**
   * 客端每幀獨立倒數視覺回饋計時器（修正非房主死亡復活後 cameraShakeTimer 永遠不歸零導致畫面持續抖動的 Bug！）
   */
  public tickLocalVisualTimers(dt: number): void {
    this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
    if (this.cameraShakeTimer <= 0) {
      this.cameraShakeIntensity = 1.0;
    }
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.shieldHitFlash = Math.max(0, this.shieldHitFlash - dt * 6.5);
    this.ultBannerTimer = Math.max(0, this.ultBannerTimer - dt);
    this.ultActiveAuraTimer = Math.max(0, this.ultActiveAuraTimer - dt);
  }

  /**
   * 客端本地移動預測（Client-Side Movement Prediction）
   * 讓非房主在按下 WASD 與跳躍時 0ms 立即反應（與房主完全相同手感），不需等封包繞行雲端兩圈才動！
   */
  public predictGuestMovement(
    cmd: UnitCommand,
    world: CollisionWorld,
    dt: number
  ): void {
    const forwardX = -Math.sin(cmd.aimYaw);
    const forwardZ = -Math.cos(cmd.aimYaw);
    const rightX = Math.cos(cmd.aimYaw);
    const rightZ = -Math.sin(cmd.aimYaw);

    let desiredVx = 0;
    let desiredVz = 0;

    if (this.stunTimer > 0 || this.freezeTimer > 0 || this.deadeyeTimer > 0) {
      desiredVx = 0;
      desiredVz = 0;
    } else {
      let speedMult = this.slowTimer > 0 ? Math.min(this.slowFactor, 0.72) : 1.0;
      if (this.shieldActive) speedMult *= 0.65;
      if (this.isAimingAds) speedMult *= 0.68;
      if (this.titanSlamChargeTimer > 0) speedMult *= 0.35;
      if (this.stealthTimer > 0) speedMult *= 1.45;
      if (this.voltOrbTimer > 0) speedMult *= 1.95;
      if (this.frostfangUltTimer > 0) speedMult *= 1.3;
      if (this.speedBuffTimer > 0 || this.musicBuffTimer > 0) speedMult *= 1.28;
      if (cmd.moveForward < 0) {
        const backRatio = Math.min(1, -cmd.moveForward);
        speedMult *= 1 - 0.22 * backRatio;
      }

      const effectiveSpeed = this.config.moveSpeed * speedMult;
      desiredVx = (forwardX * cmd.moveForward + rightX * cmd.moveRight) * effectiveSpeed;
      desiredVz = (forwardZ * cmd.moveForward + rightZ * cmd.moveRight) * effectiveSpeed;
    }

    const accel = this.grounded ? this.groundAccel : this.airAccel;
    const maxDeltaV = accel * dt;
    const dvx = desiredVx - this.velocity.x;
    const dvz = desiredVz - this.velocity.z;
    const dvLen = Math.hypot(dvx, dvz);
    if (dvLen <= maxDeltaV) {
      this.velocity.x = desiredVx;
      this.velocity.z = desiredVz;
    } else if (dvLen > 1e-6) {
      this.velocity.x += (dvx / dvLen) * maxDeltaV;
      this.velocity.z += (dvz / dvLen) * maxDeltaV;
    }

    if (
      cmd.jump &&
      this.grounded &&
      this.stunTimer <= 0 &&
      this.freezeTimer <= 0 &&
      this.deadeyeTimer <= 0
    ) {
      this.velocity.y = this.jumpSpeed;
      this.grounded = false;
    }

    this.velocity.y -= this.gravity * dt;

    const result = world.moveCharacter(
      this.position,
      this.velocity,
      dt,
      this.radius,
      this.height,
      this.grounded
    );
    this.position = result.position;
    this.velocity = result.velocity;
    this.grounded = result.grounded;
    this.onHighGround = result.onHighGround;

    if (this.stunTimer <= 0 && this.freezeTimer <= 0) {
      this.facingYaw = cmd.aimYaw;
    }
  }

  public getViewmodelState(): Omit<ViewmodelState, 'yawDelta' | 'pitchDelta'> {
    return {
      heroId: this.heroId,
      moveSpeed: Math.hypot(this.velocity.x, this.velocity.z),
      grounded: this.grounded,
      verticalVel: this.velocity.y,
      recoil: this.recoilAnim,
      swingAnim: this.swingAnim,
      swingSide: this.swingSide,
      reloading: this.reloadTimer > 0,
      sniperCharge: this.isAimingAds ? 1 : 0,
      shieldActive: this.shieldActive && this.shieldHp > 0,
      shieldRatio: this.shieldHp / Math.max(1, this.maxShield),
      shieldHitFlash: this.shieldHitFlash,
      stealthActive: this.stealthTimer > 0,
      overdriveActive: this.overdriveTimer > 0 || this.blazeUltTimer > 0 || this.frostfangUltTimer > 0,
      blazeRocketMode: this.blazeRocketMode,
      voltOrbActive: this.voltOrbTimer > 0,
    };
  }

  public getHudSnapshot(): HeroHudSnapshot {
    const reloadTotal = this.config.reloadDuration ?? 1.2;
    return {
      heroId: this.heroId,
      config: this.config,
      facingYaw: this.facingYaw,
      recentDamageSources: this.recentDamageSources,
      hp: this.hp,
      maxHp: this.maxHp,
      tempShieldHp: this.tempShieldHp,
      damageBuffRemaining: this.damageBuffTimer,
      level: this.level,
      xp: this.xp,
      xpToNext: this.getXpToNextLevel(),
      ammo: this.ammo,
      maxAmmo: this.maxAmmo,
      reloading: this.reloadTimer > 0,
      reloadProgress: this.reloadTimer > 0 ? 1 - this.reloadTimer / reloadTotal : 1,
      sniperCharge: this.isAimingAds ? 1 : 0,
      overdriveRemaining: Math.max(this.overdriveTimer, this.blazeUltTimer),
      shieldHp: Math.round(this.shieldHp),
      maxShield: this.maxShield,
      shieldActive: this.shieldActive,
      shieldBrokenTimer: this.shieldBrokenTimer,
      stealthRemaining: this.stealthTimer,
      speedBuffRemaining: this.speedBuffTimer,
      stunRemaining: this.stunTimer,
      freezeRemaining: this.freezeTimer,
      ccImmuneRemaining: this.ccImmuneTimer,
      lockedByHawkeyeRemaining: this.lockedByHawkeyeTimer,
      deadeyeRemaining: this.deadeyeTimer,
      deadeyeLockCount: this.deadeyeLockedIds.size,
      deadeyeLockedIds: [...this.deadeyeLockedIds],
      shadowCloneRemaining: this.shadowCloneTimer,
      blazeRocketActive: this.blazeRocketMode,
      voltOrbActive: this.voltOrbTimer > 0,
      titanSlamCharging: this.titanSlamChargeTimer > 0,
      qCharges: this.qCharges,
      qMaxCharges: this.qMaxCharges,
      qRechargeProgress: this.qMaxCharges > 1 && this.qCharges < this.qMaxCharges ? 1 - this.qRechargeTimer / 5.0 : 1,
      ultBannerTimer: this.ultBannerTimer,
      ultBannerName: this.ultBannerName,
      ultBannerColor: this.ultBannerColor,
      ultActiveAuraTimer: this.ultActiveAuraTimer,
      cooldowns: {
        primary: this.cdPrimary,
        secondary: this.cdSecondary,
        skillQ: this.cdQ,
        skillE: this.cdE,
      },
      maxCooldowns: {
        primary: this.config.skills.primary.cooldown,
        secondary: this.config.skills.secondary.cooldown,
        skillQ: this.config.skills.skillQ.cooldown,
        skillE: this.config.skills.skillE.cooldown,
      },
      hitFlashTimer: this.hitFlashTimer,
    };
  }

  public syncVisual(dt: number, viewerTeam?: Team): void {
    const hiddenFromEnemy =
      this.stealthTimer > 0 && viewerTeam !== undefined && this.team !== viewerTeam;
    this.mesh.visible = !this.isLocalFirstPerson && this.alive && !hiddenFromEnemy;
    this.mesh.position.set(this.position.x, this.position.y, this.position.z);
    this.bodyGroup.rotation.y = this.facingYaw;

    if (!this.isLocalFirstPerson && this.alive && !hiddenFromEnemy) {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const isMoving = this.grounded && horizSpeed > 0.35;

      // 1. 完整跑步擺動、待機呼吸與跳躍肢體動作（告別死板平移！）
      if (isMoving) {
        this.animPhase += dt * Math.min(13, horizSpeed * 1.55);
        const stride = Math.sin(this.animPhase) * 0.72;
        const bounce = Math.abs(Math.cos(this.animPhase)) * 0.11;

        this.rigGroup.position.y = bounce;
        this.upperBodyGroup.rotation.x = -Math.min(0.18, horizSpeed * 0.022);
        this.upperBodyGroup.rotation.y = Math.sin(this.animPhase) * 0.08;

        if (this.leftLegPivot) this.leftLegPivot.rotation.x = stride;
        if (this.rightLegPivot) this.rightLegPivot.rotation.x = -stride;
        if (this.leftArmPivot) this.leftArmPivot.rotation.x = -stride * 0.65;
        if (this.rightArmPivot) this.rightArmPivot.rotation.x = stride * 0.65;
      } else if (!this.grounded) {
        this.rigGroup.position.y = 0;
        this.upperBodyGroup.rotation.x = -0.08;
        if (this.leftLegPivot) this.leftLegPivot.rotation.x = 0.4;
        if (this.rightLegPivot) this.rightLegPivot.rotation.x = -0.35;
        if (this.leftArmPivot) this.leftArmPivot.rotation.x = -0.45;
        if (this.rightArmPivot) this.rightArmPivot.rotation.x = -0.45;
      } else {
        // 待機自然呼吸
        this.animPhase += dt * 2.4;
        const breath = Math.sin(this.animPhase) * 0.025;
        this.rigGroup.position.y = breath;
        const decay = Math.max(0, 1 - 10 * dt);
        this.upperBodyGroup.rotation.x *= decay;
        this.upperBodyGroup.rotation.y *= decay;
        if (this.leftLegPivot) this.leftLegPivot.rotation.x *= decay;
        if (this.rightLegPivot) this.rightLegPivot.rotation.x *= decay;
        if (this.leftArmPivot) this.leftArmPivot.rotation.x = breath * 1.5;
        if (this.rightArmPivot) this.rightArmPivot.rotation.x = -breath * 1.5;
      }

      // 2. 攻擊揮砍／射擊後座／坦克舉盾專屬動作
      if (this.swingAnim > 0) {
        const swingArc = Math.sin(this.swingAnim * Math.PI);
        this.upperBodyGroup.rotation.y = swingArc * 0.55 * this.swingSide;
        if (this.rightArmPivot) {
          this.rightArmPivot.rotation.x = -1.25;
          this.rightArmPivot.rotation.y = -0.9 + swingArc * 1.9;
        }
        if (this.heroId === 'shadowblade' && this.leftArmPivot) {
          this.leftArmPivot.rotation.x = -1.15;
          this.leftArmPivot.rotation.y = 0.8 - swingArc * 1.7;
        }
      } else {
        if (this.rightArmPivot) this.rightArmPivot.rotation.y *= Math.max(0, 1 - 12 * dt);
        if (this.leftArmPivot) this.leftArmPivot.rotation.y *= Math.max(0, 1 - 12 * dt);
      }

      if (this.recoilAnim > 0 && this.rightArmPivot) {
        this.rightArmPivot.rotation.x = -1.15 - this.recoilAnim * 0.35;
      } else if (
        (this.heroId === 'hawkeye' || this.heroId === 'blaze' || this.heroId === 'pulse') &&
        this.rightArmPivot
      ) {
        // 持槍職業平時端槍前舉姿態（泰坦已改為雙拳近戰，自然隨步伐擺臂！）
        this.rightArmPivot.rotation.x = -1.1;
      }

      if (this.config.hasEnergyShield && this.shieldActive && this.leftArmPivot) {
        this.leftArmPivot.rotation.x = -1.35;
      }

      // 3. 職業背後飾品動態（法師星環／電環、奶媽多片羽翼拍動、刺客雙尾圍巾與鷹眼披肩飄揚）
      if (this.backOrnament) {
        if (this.heroId === 'starwhisper' || this.heroId === 'volt' || this.heroId === 'pulse') {
          this.backOrnament.rotation.z += dt * (this.heroId === 'volt' ? 4.2 : 2.2);
        } else if (this.heroId === 'dawnlight') {
          const flap = Math.sin(this.animPhase * 1.4) * 0.16;
          this.backOrnament.scale.set(1 + flap * 0.28, 1, 1);
          this.backOrnament.position.y = 1.43 + Math.sin(this.animPhase * 1.4) * 0.04;
        } else if (
          this.heroId === 'shadowblade' ||
          this.heroId === 'frostfang' ||
          this.heroId === 'hawkeye'
        ) {
          // 負角度讓披風／圍巾朝背後 (+Z) 隨跑動迎風向後飄揚！
          this.backOrnament.rotation.x = -(
            0.22 +
            Math.min(0.66, horizSpeed * 0.08) +
            Math.sin(this.animPhase * 2.2) * 0.1
          );
        }
      }

      // 4. 頭頂控制暈眩金星、3D 冰封外殼、霜牙寒冰標記、律動跳動音符與雷鳴暗黑雷球變身！
      if (this.stunStarsGroup) {
        this.stunStarsGroup.visible = this.stunTimer > 0;
        if (this.stunStarsGroup.visible) {
          this.stunStarsGroup.rotation.y += dt * 5.2;
        }
      }
      if (this.freezeCageMesh) {
        this.freezeCageMesh.visible = this.freezeTimer > 0;
      }
      if (this.frostMarkGroup) {
        this.frostMarkGroup.visible = this.frostMarkTimer > 0;
        if (this.frostMarkGroup.visible) {
          this.frostMarkGroup.rotation.y += dt * 4.5;
        }
      }
      if (this.musicNotesGroup) {
        const showNotes = this.pulseFieldTimer > 0 || this.ccImmuneTimer > 0 || this.musicBuffTimer > 0;
        this.musicNotesGroup.visible = showNotes;
        if (showNotes) {
          this.musicNotesGroup.rotation.y += dt * 3.2;
          this.musicNotesGroup.children.forEach((child, idx) => {
            child.position.y = Math.sin(this.animPhase * 2.5 + idx * 2.1) * 0.22;
          });
        }
      }
      if (this.voltOrbGroup) {
        const inOrb = this.voltOrbTimer > 0;
        this.voltOrbGroup.visible = inOrb;
        this.rigGroup.visible = !inOrb;
        if (inOrb) {
          this.voltOrbGroup.rotation.y += dt * 9.0;
          this.voltOrbGroup.rotation.x += dt * 6.5;
        }
      } else {
        this.rigGroup.visible = true;
      }

      // 5. 受擊閃白與刺客潛行（敵方完全隱形，己方隊友呈現半透明幽影！）
      if (this.torsoMat) {
        if (this.hitFlashTimer > 0) {
          this.torsoMat.color.setHex(0xffffff);
          this.torsoMat.emissive.setHex(0xffffff);
          this.torsoMat.emissiveIntensity = 0.6;
        } else {
          this.torsoMat.color.setHex(this.baseBodyHex);
          this.torsoMat.emissive.setHex(0x000000);
          this.torsoMat.emissiveIntensity = 0;
        }
      }
      const stealthGhost = this.stealthTimer > 0;
      this.rigGroup.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
          child.material.transparent = stealthGhost;
          child.material.opacity = stealthGhost ? 0.3 : 1;
        }
      });
    }

    if (this.shieldVisual) {
      this.shieldVisual.visible = this.shieldActive && this.shieldHp > 0;
      if (this.shieldVisual.visible && this.shieldPanelMat) {
        const ratio = this.shieldHp / this.maxShield;
        this.shieldPanelMat.color.setHex(
          this.team === 'blue'
            ? ratio < 0.25 ? 0xf87171 : 0x38bdf8
            : ratio < 0.25 ? 0xfacc15 : 0xfb7185
        );
        this.shieldPanelMat.opacity = 0.3 + 0.15 * ratio;
      }
    }
  }

  /**
   * 建構十大英雄精緻風格化 3D 人設模型（委派給獨立模組 HeroRigBuilder）＋ 共用戰鬥狀態特效層
   */
  private rebuildVisualRig(): void {
    this.bodyGroup.clear();
    this.stunStarsGroup = null;
    this.freezeCageMesh = null;
    this.frostMarkGroup = null;
    this.musicNotesGroup = null;
    this.voltOrbGroup = null;
    this.shieldVisual = null;
    this.shieldPanelMat = null;

    const rig = buildHeroCharacterRig(this.heroId, this.team, this.config);
    this.rigGroup = rig.rigGroup;
    this.upperBodyGroup = rig.upperBodyGroup;
    this.leftLegPivot = rig.leftLegPivot;
    this.rightLegPivot = rig.rightLegPivot;
    this.leftArmPivot = rig.leftArmPivot;
    this.rightArmPivot = rig.rightArmPivot;
    this.backOrnament = rig.backOrnament;
    this.torsoMat = rig.torsoMat;
    this.baseBodyHex = rig.baseBodyHex;
    this.bodyGroup.add(this.rigGroup);

    const isBlue = this.team === 'blue';
    const teamGlow = isBlue ? 0x38bdf8 : 0xff4d4f;
    const isTank = this.config.roleGroup === 'tank';
    const scale = rig.bodyScale;
    const overheadY = Math.max(2.26, rig.headTopY + 0.18);

    // 腳底鮮明藍／紅陣營辨識大光圈
    const footRing = new THREE.Mesh(
      new THREE.RingGeometry(0.56 * scale, 0.76 * scale, 28),
      new THREE.MeshBasicMaterial({
        color: teamGlow,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    footRing.rotation.x = -Math.PI / 2;
    footRing.position.y = 0.04;
    this.bodyGroup.add(footRing);

    // 頭頂控制暈眩旋轉星星（3 顆發光金星環繞旋轉）
    const stunStars = new THREE.Group();
    stunStars.position.y = overheadY;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.02, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.65 })
    );
    orbitRing.rotation.x = Math.PI / 2;
    stunStars.add(orbitRing);
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), starMat);
      star.position.set(Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46);
      stunStars.add(star);
    }
    stunStars.visible = false;
    this.stunStarsGroup = stunStars;
    this.bodyGroup.add(stunStars);

    // 3D 半透明冰封晶塊外殼（霜牙 Q / E 冰凍目標時顯現！）
    const freezeCage = new THREE.Mesh(
      new THREE.BoxGeometry(1.15 * scale, 2.15, 1.15 * scale),
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.45,
        roughness: 0.15,
      })
    );
    freezeCage.position.y = 1.1;
    freezeCage.visible = false;
    this.freezeCageMesh = freezeCage;
    this.bodyGroup.add(freezeCage);

    // 霜牙右鍵「寒冰標記」頭頂旋轉菱形冰晶
    const frostMark = new THREE.Group();
    frostMark.position.y = 2.55 + (isTank ? 0.18 : 0);
    const markMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), markMat);
    crystal.scale.set(0.8, 1.5, 0.8);
    const markRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 6, 16), markMat);
    markRing.rotation.x = Math.PI / 2;
    frostMark.add(crystal, markRing);
    frostMark.visible = false;
    this.frostMarkGroup = frostMark;
    this.bodyGroup.add(frostMark);

    // 律動 E「持續跳動 3D 音符（♪ ♫）」與免控光環
    const notesGroup = new THREE.Group();
    notesGroup.position.y = 2.45 + (isTank ? 0.18 : 0);
    const noteColors = [0x4ade80, 0x38bdf8, 0xfacc15];
    for (let n = 0; n < 3; n++) {
      const a = (n / 3) * Math.PI * 2;
      const noteHolder = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: noteColors[n] });
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), mat);
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.04), mat);
      stem.position.set(0.08, 0.16, 0);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.04), mat);
      flag.position.set(0.14, 0.3, 0);
      noteHolder.add(head, stem, flag);
      noteHolder.position.set(Math.cos(a) * 0.58, 0, Math.sin(a) * 0.58);
      notesGroup.add(noteHolder);
    }
    notesGroup.visible = false;
    this.musicNotesGroup = notesGroup;
    this.bodyGroup.add(notesGroup);

    // 雷鳴 E「無敵暗黑閃電雷球」變身外觀
    if (this.heroId === 'volt') {
      const orbGroup = new THREE.Group();
      orbGroup.position.y = 1.25;
      const darkCore = new THREE.Mesh(
        new THREE.SphereGeometry(0.78, 16, 14),
        new THREE.MeshBasicMaterial({ color: 0x09090b })
      );
      const arcShell = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.95, 1),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          wireframe: true,
          transparent: true,
          opacity: 0.9,
        })
      );
      const arcRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.12, 0.05, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 })
      );
      orbGroup.add(darkCore, arcShell, arcRing);
      orbGroup.visible = false;
      this.voltOrbGroup = orbGroup;
      this.bodyGroup.add(orbGroup);
    }

    if (isTank) {
      const shieldGroup = new THREE.Group();
      shieldGroup.position.set(0, 1.55, -1.65);
      const panelMat = new THREE.MeshStandardMaterial({
        color: teamGlow,
        emissive: teamGlow,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.shieldPanelMat = panelMat;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 3.2), panelMat);
      const borderMat = new THREE.MeshBasicMaterial({ color: teamGlow });
      const topB = new THREE.Mesh(new THREE.BoxGeometry(4.86, 0.1, 0.1), borderMat);
      topB.position.y = 1.6;
      const botB = topB.clone();
      botB.position.y = -1.6;
      shieldGroup.add(panel, topB, botB);
      shieldGroup.visible = false;
      this.shieldVisual = shieldGroup;
      this.bodyGroup.add(shieldGroup);
    }
  }
}

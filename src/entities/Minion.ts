import * as THREE from 'three';
import { LaneId } from '../game/map/ArenaData';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { CombatTarget } from '../game/types/HeroTypes';
import { cloneVec3, normalizeVec3, subVec3, Team, Vec3 } from '../game/types/Team';

export type MinionType = 'melee' | 'ranged';
export type MinionTier = 1 | 2 | 3;

export interface MinionActionResult {
  rangedShot?: {
    ownerId: string;
    team: Team;
    origin: Vec3;
    direction: Vec3;
    damage: number;
    color: number;
  };
  meleeHit?: {
    attacker: Minion;
    target: CombatTarget;
    damage: number;
  };
}

/**
 * 兵線小兵實體（近戰小兵／遠程小兵）
 * 沿指定路線巡航推進，自動索敵交火（小兵 > 英雄 > 防禦塔 > 主堡）。
 */
export class Minion implements CombatTarget {
  public readonly id: string;
  public readonly label: string;
  public readonly team: Team;
  public readonly targetKind = 'minion' as const;
  public readonly lane: LaneId;
  public readonly minionType: MinionType;
  public readonly tier: MinionTier;
  public readonly radius = 0.45;
  public readonly height = 1.3;

  public position: Vec3;
  public velocity: Vec3 = { x: 0, y: 0, z: 0 };
  public hp: number;
  public maxHp: number;
  public alive = true;
  public stunTimer = 0;
  public slowTimer = 0;
  public slowFactor = 1;
  public lastDamagedById: string | null = null;

  public readonly mesh = new THREE.Group();

  private readonly waypoints: Vec3[];
  private waypointIndex = 0;
  private readonly moveSpeed = 4.5;
  private readonly aggroRange = 13.5;
  private readonly attackRange: number;
  private readonly attackCooldownDuration: number;
  private readonly attackDamage: number;

  private attackCooldown = 0;
  private hitFlashTimer = 0;
  private grounded = true;
  private stuckTimer = 0;
  private lastCheckPos: Vec3;
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private readonly baseColorHex: number;
  private readonly stunStarsGroup: THREE.Group;

  constructor(
    id: string,
    team: Team,
    lane: LaneId,
    minionType: MinionType,
    tier: MinionTier,
    spawnPos: Vec3,
    waypoints: Vec3[]
  ) {
    this.id = id;
    this.team = team;
    this.lane = lane;
    this.minionType = minionType;
    this.tier = tier;
    const tierPrefix = tier === 3 ? '超級' : tier === 2 ? '精銳' : '';
    this.label = `${tierPrefix}${minionType === 'melee' ? '近戰小兵' : '遠程小兵'}`;
    this.position = cloneVec3(spawnPos);
    this.lastCheckPos = cloneVec3(spawnPos);
    this.waypoints = waypoints;

    // 隨時間三階段進化數值（Lv.1 基礎 -> Lv.2 精銳 -> Lv.3 超級攻城小兵）
    const hpMult = tier === 3 ? 2.25 : tier === 2 ? 1.55 : 1.0;
    const dmgMult = tier === 3 ? 2.2 : tier === 2 ? 1.52 : 1.0;
    const visualScale = tier === 3 ? 1.36 : tier === 2 ? 1.18 : 1.0;

    this.maxHp = Math.round((minionType === 'melee' ? 360 : 240) * hpMult);
    this.hp = this.maxHp;
    this.attackRange = minionType === 'melee' ? 2.6 : 10.5;
    this.attackCooldownDuration = minionType === 'melee' ? 1.05 : 1.3;
    this.attackDamage = Math.round((minionType === 'melee' ? 26 : 32) * dmgMult);

    const isBlue = team === 'blue';
    this.baseColorHex = isBlue ? 0x2563eb : 0xdc2626;
    const accent = isBlue ? 0x38bdf8 : 0xfb923c;

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: this.baseColorHex,
      roughness: 0.52,
      metalness: 0.2,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.65,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 1.25,
    });

    if (minionType === 'melee') {
      // 近戰小兵：敦實重甲＋胸盾
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.78, 0.56), this.bodyMat);
      body.position.y = 0.55;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.42), darkMat);
      head.position.y = 1.12;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.08), glowMat);
      visor.position.set(0, 1.14, 0.21);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.62, 0.1), glowMat);
      shield.position.set(0.28, 0.58, 0.34);
      this.mesh.add(body, head, visor, shield);
    } else {
      // 遠程小兵：尖頂法袍＋懸浮法球
      const robe = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.95, 6), this.bodyMat);
      robe.position.y = 0.48;
      robe.castShadow = true;
      const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), darkMat);
      head.position.y = 1.08;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), glowMat);
      orb.position.set(0, 1.05, 0.46);
      this.mesh.add(robe, head, orb);
    }

    // 進化外觀識別：Lv.2 加上金色進化冠飾、Lv.3 額外加上懸浮熾金攻城光環並放大體型！
    if (tier >= 2) {
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.4,
      });
      const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), goldMat);
      crown.position.y = 1.46;
      this.mesh.add(crown);

      if (tier === 3) {
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 6, 18), goldMat);
        halo.rotation.x = Math.PI / 2;
        halo.position.y = 1.35;
        this.mesh.add(halo);
      }
    }

    // 小兵受控（暈眩）頭頂旋轉星星
    this.stunStarsGroup = new THREE.Group();
    this.stunStarsGroup.position.y = 1.62;
    const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), starMat);
      star.position.set(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
      this.stunStarsGroup.add(star);
    }
    this.stunStarsGroup.visible = false;
    this.mesh.add(this.stunStarsGroup);

    this.mesh.scale.setScalar(visualScale);
    this.mesh.position.set(this.position.x, this.position.y, this.position.z);
  }

  public takeDamage(amount: number, sourceId: string): number {
    if (!this.alive || amount <= 0) return 0;
    const actual = Math.min(this.hp, Math.round(amount));
    this.hp = Math.max(0, this.hp - actual);
    this.lastDamagedById = sourceId;
    this.hitFlashTimer = 0.12;
    if (this.hp <= 0) {
      this.alive = false;
    }
    return actual;
  }

  public heal(amount: number): number {
    if (!this.alive || this.hp >= this.maxHp || amount <= 0) return 0;
    const actual = Math.min(this.maxHp - this.hp, Math.round(amount));
    this.hp += actual;
    return actual;
  }

  public applyKnockback(impulse: Vec3): void {
    this.velocity.x += impulse.x;
    this.velocity.y += impulse.y;
    this.velocity.z += impulse.z;
    if (impulse.y > 0.2) this.grounded = false;
  }

  public applyStun(duration: number): void {
    this.stunTimer = Math.max(this.stunTimer, duration);
  }

  public applySlow(duration: number, factor: number): void {
    this.slowTimer = Math.max(this.slowTimer, duration);
    this.slowFactor = Math.min(this.slowFactor, factor);
  }

  public update(
    dt: number,
    world: CollisionWorld,
    allTargets: CombatTarget[],
    allMinions: Minion[]
  ): MinionActionResult {
    const out: MinionActionResult = {};
    if (!this.alive) return out;

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.stunTimer > 0) this.stunTimer = Math.max(0, this.stunTimer - dt);
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
      if (this.slowTimer <= 0) this.slowFactor = 1;
    }

    // 1. 索敵（小兵 > 英雄 > 防禦塔 > 主堡，嚴格檢查視線避免隔著高牆拉怪卡牆！）
    const target = this.findNearestEnemy(world, allTargets);

    let desiredVx = 0;
    let desiredVz = 0;

    if (this.stunTimer <= 0) {
      if (target) {
        const dx = target.position.x - this.position.x;
        const dz = target.position.z - this.position.z;
        const dist = Math.hypot(dx, dz);
        const effectiveRange = this.attackRange + target.radius;

        // 朝向目標
        this.mesh.rotation.y = Math.atan2(dx, dz);

        if (dist <= effectiveRange) {
          // 進入射程：停步攻擊
          if (this.attackCooldown <= 0) {
            this.attackCooldown = this.attackCooldownDuration;
            if (this.minionType === 'melee') {
              out.meleeHit = { attacker: this, target, damage: this.attackDamage };
            } else {
              const origin: Vec3 = {
                x: this.position.x,
                y: this.position.y + 1.0,
                z: this.position.z,
              };
              const aimPt: Vec3 = {
                x: target.position.x,
                y: target.position.y + Math.min(1.4, target.height * 0.55),
                z: target.position.z,
              };
              out.rangedShot = {
                ownerId: this.id,
                team: this.team,
                origin,
                direction: normalizeVec3(subVec3(aimPt, origin)),
                damage: this.attackDamage,
                color: this.team === 'blue' ? 0x38bdf8 : 0xfb923c,
              };
            }
          }
        } else if (dist > 1e-4) {
          const spd = this.moveSpeed * this.slowFactor;
          desiredVx = (dx / dist) * spd;
          desiredVz = (dz / dist) * spd;
        }
      } else {
        // 沿著指定路線巡航前往敵方主堡
        const wp = this.waypoints[this.waypointIndex];
        if (wp) {
          const dx = wp.x - this.position.x;
          const dz = wp.z - this.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 4.5 && this.waypointIndex < this.waypoints.length - 1) {
            this.waypointIndex += 1;
          } else if (dist > 0.5) {
            const spd = this.moveSpeed * this.slowFactor;
            desiredVx = (dx / dist) * spd;
            desiredVz = (dz / dist) * spd;
            this.mesh.rotation.y = Math.atan2(dx, dz);
          }
        }
      }

      // 避開防禦塔與主堡實體（平滑從側邊繞過，絕不堆積卡在防禦塔後面！）
      const movingIntent = Math.hypot(desiredVx, desiredVz) > 0.5;
      if (movingIntent) {
        for (const obstacle of allTargets) {
          if (!obstacle.alive) continue;
          if (obstacle.targetKind !== 'tower' && obstacle.targetKind !== 'core') continue;
          // 若這個塔／主堡本身就是正在攻擊的目標則不繞開
          if (target && target.id === obstacle.id) continue;

          const ox = this.position.x - obstacle.position.x;
          const oz = this.position.z - obstacle.position.z;
          const dist = Math.hypot(ox, oz);
          const avoidRadius = obstacle.radius + this.radius + 2.8;
          if (dist < avoidRadius && dist > 1e-4) {
            const nx = ox / dist;
            const nz = oz / dist;
            // 推離力＋固定順時針切線繞行力，保證小兵順暢滑過防禦塔側邊
            const strength = ((avoidRadius - dist) / avoidRadius) * 9.5;
            desiredVx += (nx + -nz * 1.15) * strength;
            desiredVz += (nz + nx * 1.15) * strength;
          }
        }

        // 卡住自救：若想移動卻 0.35s 內幾乎沒前進，直接往目前兵線路徑點中心拉回並側滑脫困
        const moved = Math.hypot(
          this.position.x - this.lastCheckPos.x,
          this.position.z - this.lastCheckPos.z
        );
        if (moved < 0.08 * dt * 60) {
          this.stuckTimer += dt;
          if (this.stuckTimer > 0.32) {
            const wp = this.waypoints[this.waypointIndex];
            if (wp) {
              const wx = wp.x - this.position.x;
              const wz = wp.z - this.position.z;
              const wLen = Math.max(0.01, Math.hypot(wx, wz));
              desiredVx = (wx / wLen) * this.moveSpeed * 1.15;
              desiredVz = (wz / wLen) * this.moveSpeed * 1.15;
            }
            const dirLen = Math.max(0.01, Math.hypot(desiredVx, desiredVz));
            const perpX = -desiredVz / dirLen;
            const perpZ = desiredVx / dirLen;
            desiredVx += perpX * this.moveSpeed * 0.9;
            desiredVz += perpZ * this.moveSpeed * 0.9;
          }
        } else {
          this.stuckTimer = 0;
        }
        this.lastCheckPos.x = this.position.x;
        this.lastCheckPos.z = this.position.z;
      }

      // 小兵彼此之間輕微分離力（避免重疊成同一點）
      for (const other of allMinions) {
        if (other === this || !other.alive) continue;
        const sx = this.position.x - other.position.x;
        const sz = this.position.z - other.position.z;
        const dSq = sx * sx + sz * sz;
        if (dSq > 1e-4 && dSq < 1.55) {
          const d = Math.sqrt(dSq);
          const push = (1.25 - d) * 4.5;
          desiredVx += (sx / d) * push;
          desiredVz += (sz / d) * push;
        }
      }
    }

    // 融合擊退速度與預期移動速度
    const blend = Math.min(1, 8 * dt);
    this.velocity.x += (desiredVx - this.velocity.x) * blend;
    this.velocity.z += (desiredVz - this.velocity.z) * blend;
    this.velocity.y -= 26 * dt;

    const res = world.moveCharacter(
      this.position,
      this.velocity,
      dt,
      this.radius,
      this.height,
      this.grounded
    );
    this.position = res.position;
    this.velocity = res.velocity;
    this.grounded = res.grounded;

    // 視覺顏色回饋
    if (this.hitFlashTimer > 0) {
      this.bodyMat.color.setHex(0xffffff);
      this.bodyMat.emissive.setHex(0xffffff);
      this.bodyMat.emissiveIntensity = 0.65;
    } else if (this.slowTimer > 0) {
      this.bodyMat.color.setHex(0x38bdf8);
      this.bodyMat.emissive.setHex(0x0284c7);
      this.bodyMat.emissiveIntensity = 0.4;
    } else {
      this.bodyMat.color.setHex(this.baseColorHex);
      this.bodyMat.emissive.setHex(0x000000);
      this.bodyMat.emissiveIntensity = 0;
    }

    this.stunStarsGroup.visible = this.stunTimer > 0;
    if (this.stunStarsGroup.visible) {
      this.stunStarsGroup.rotation.y += dt * 5.2;
    }

    this.mesh.position.set(this.position.x, this.position.y, this.position.z);
    return out;
  }

  public dispose(): void {
    this.mesh.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
  }

  private findNearestEnemy(world: CollisionWorld, allTargets: CombatTarget[]): CombatTarget | null {
    let best: CombatTarget | null = null;
    let bestScore = Infinity;
    const myEye: Vec3 = { x: this.position.x, y: this.position.y + 1.0, z: this.position.z };

    for (const t of allTargets) {
      if (!t.alive) continue;
      if (t.targetKind !== 'wall' && t.team === this.team) continue;
      const dist = Math.hypot(t.position.x - this.position.x, t.position.z - this.position.z);
      if (dist > this.aggroRange + t.radius) continue;

      // 必須有直接視線（無高牆阻擋）才會索敵，徹底杜絕小兵撞高牆卡死！
      if (t.targetKind !== 'wall') {
        const targetEye: Vec3 = {
          x: t.position.x,
          y: t.position.y + Math.min(1.5, t.height * 0.6),
          z: t.position.z,
        };
        if (!world.hasLineOfSight(myEye, targetEye)) continue;
      }

      const priorityOffset =
        t.targetKind === 'minion'
          ? 0
          : t.targetKind === 'hero'
            ? 2.0
            : t.targetKind === 'tower'
              ? 4.0
              : 5.5;
      const score = dist + priorityOffset;
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }
}

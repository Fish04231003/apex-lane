import * as THREE from 'three';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { CombatTarget, EnergyShieldVolume } from '../game/types/HeroTypes';
import {
  dotVec3,
  lengthVec3,
  normalizeVec3,
  subVec3,
  Team,
  Vec3,
} from '../game/types/Team';

export type ProjectileKind =
  | 'arcane_orb'
  | 'enemy_bolt'
  | 'light_pulse'
  | 'fire_grenade'
  | 'rocket'
  | 'boulder'
  | 'ice_dagger';

export interface ProjectileConfig {
  id: string;
  ownerId: string;
  team: Team;
  kind: ProjectileKind;
  origin: Vec3;
  direction: Vec3;
  speed: number;
  damage: number;
  healAmount?: number;
  falloffStart?: number;
  maxRange?: number;
  radius: number;
  maxLifetime: number;
  color: number;
  gravity?: number;
  homingTargetId?: string | null;
  homingTurnRate?: number;
}

export interface ProjectileHitResult {
  type: 'shield' | 'target' | 'ally_heal' | 'world';
  point: Vec3;
  target?: CombatTarget;
  shield?: EnergyShieldVolume;
}

/**
 * 射線段與立體能量盾（有限矩形平面）的精準物理求交
 * 用於驗證「坦克能量盾真實攔截敵方子彈與投射物」核心規格。
 */
export function intersectSegmentWithShield(
  p0: Vec3,
  p1: Vec3,
  shield: EnergyShieldVolume,
  padRadius = 0
): { point: Vec3; t: number } | null {
  if (!shield.active) return null;

  const seg = subVec3(p1, p0);
  const denom = dotVec3(seg, shield.normal);
  if (Math.abs(denom) < 1e-6) return null;

  const t = dotVec3(subVec3(shield.center, p0), shield.normal) / denom;
  if (t < 0 || t > 1) return null;

  const hitPoint: Vec3 = {
    x: p0.x + seg.x * t,
    y: p0.y + seg.y * t,
    z: p0.z + seg.z * t,
  };

  const rel = subVec3(hitPoint, shield.center);
  const localX = dotVec3(rel, shield.right);
  const localY = rel.y;

  if (
    Math.abs(localX) <= shield.halfWidth + padRadius &&
    Math.abs(localY) <= shield.halfHeight + padRadius
  ) {
    return { point: hitPoint, t };
  }

  return null;
}

/**
 * 實體投射物（星語自動追蹤奧術法球、敵方射擊木樁／遠程小兵子彈）
 */
export class Projectile {
  public readonly id: string;
  public readonly ownerId: string;
  public readonly team: Team;
  public readonly kind: ProjectileKind;
  public readonly damage: number;
  public readonly healAmount: number;
  public readonly radius: number;
  public readonly color: number;
  public readonly mesh: THREE.Group;

  public position: Vec3;
  public direction: Vec3;
  public velocity: Vec3;
  public alive = true;

  private readonly speed: number;
  private readonly gravity: number;
  private readonly maxLifetime: number;
  private readonly falloffStart: number;
  private readonly maxRange: number;
  private readonly homingTurnRate: number;
  private homingTargetId: string | null;
  private age = 0;
  private distanceTraveled = 0;

  constructor(cfg: ProjectileConfig) {
    this.id = cfg.id;
    this.ownerId = cfg.ownerId;
    this.team = cfg.team;
    this.kind = cfg.kind;
    this.damage = cfg.damage;
    this.healAmount = cfg.healAmount ?? 0;
    this.radius = cfg.radius;
    this.color = cfg.color;
    this.position = { ...cfg.origin };
    this.direction = normalizeVec3(cfg.direction);
    this.speed = cfg.speed;
    this.gravity = cfg.gravity ?? 0;
    this.velocity = {
      x: this.direction.x * this.speed,
      y: this.direction.y * this.speed,
      z: this.direction.z * this.speed,
    };
    this.maxLifetime = cfg.maxLifetime;
    this.falloffStart = cfg.falloffStart ?? 18;
    this.maxRange = cfg.maxRange ?? 32;
    this.homingTargetId = cfg.homingTargetId ?? null;
    this.homingTurnRate = cfg.homingTurnRate ?? 0;

    this.mesh = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: cfg.color });
    const glowMat = new THREE.MeshBasicMaterial({
      color: cfg.color,
      transparent: true,
      opacity: 0.35,
    });

    if (cfg.kind === 'boulder') {
      const rockMat = new THREE.MeshStandardMaterial({
        color: 0x64748b,
        emissive: 0x0f766e,
        emissiveIntensity: 0.35,
        roughness: 0.85,
      });
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(cfg.radius * 1.15, 0), rockMat);
      const aura = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.5, 10, 10), glowMat);
      this.mesh.add(rock, aura);
    } else if (cfg.kind === 'rocket') {
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.7,
        roughness: 0.25,
      });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.9, 10), bodyMat);
      body.rotation.x = Math.PI / 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 10), coreMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 0.58;
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 0.55, 8),
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 })
      );
      flame.rotation.x = -Math.PI / 2;
      flame.position.z = -0.68;
      this.mesh.add(body, tip, flame);
    } else if (cfg.kind === 'fire_grenade') {
      const bomb = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.15, 12, 12), coreMat);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(cfg.radius * 1.45, 0.05, 6, 14), glowMat);
      this.mesh.add(bomb, ring);
    } else if (cfg.kind === 'ice_dagger') {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(cfg.radius * 0.65, cfg.radius * 4.2, 4), coreMat);
      blade.rotation.x = Math.PI / 2;
      const aura = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.5, 8, 8), glowMat);
      this.mesh.add(blade, aura);
    } else if (cfg.kind === 'arcane_orb' || cfg.kind === 'light_pulse') {
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(cfg.radius, 1), coreMat);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.75, 12, 12), glowMat);
      this.mesh.add(orb, halo);
    } else {
      const bolt = new THREE.Mesh(
        new THREE.CapsuleGeometry(cfg.radius * 0.7, cfg.radius * 2.4, 4, 8),
        coreMat
      );
      bolt.rotation.x = Math.PI / 2;
      const halo = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius * 1.5, 8, 8), glowMat);
      this.mesh.add(bolt, halo);
    }

    this.syncVisual();
  }

  /**
   * 依飛行距離計算衰減倍率（falloffStart 內 100%，之後線性衰減至 maxRange 時歸 0）
   */
  public getFalloffMultiplier(): number {
    if (this.distanceTraveled <= this.falloffStart) return 1;
    if (this.distanceTraveled >= this.maxRange) return 0;
    const span = Math.max(0.01, this.maxRange - this.falloffStart);
    return Math.max(0, 1 - (this.distanceTraveled - this.falloffStart) / span);
  }

  public getEffectiveDamage(): number {
    return Math.round(this.damage * this.getFalloffMultiplier());
  }

  public getEffectiveHeal(): number {
    return Math.round(this.healAmount * this.getFalloffMultiplier());
  }

  public step(
    dt: number,
    world: CollisionWorld,
    targets: CombatTarget[],
    shields: EnergyShieldVolume[]
  ): ProjectileHitResult | null {
    if (!this.alive) return null;

    this.age += dt;
    if (this.age >= this.maxLifetime || this.distanceTraveled >= this.maxRange) {
      this.alive = false;
      return null;
    }

    // 輕度自動追蹤邏輯（星語左鍵奧術導引球）
    if (this.homingTargetId && this.homingTurnRate > 0) {
      const target = targets.find((t) => t.id === this.homingTargetId && t.alive);
      if (target) {
        const aimPoint: Vec3 = {
          x: target.position.x,
          y: target.position.y + target.height * 0.58,
          z: target.position.z,
        };
        const toTarget = normalizeVec3(subVec3(aimPoint, this.position));
        const blend = Math.min(1, this.homingTurnRate * dt);
        this.direction = normalizeVec3({
          x: this.direction.x + (toTarget.x - this.direction.x) * blend,
          y: this.direction.y + (toTarget.y - this.direction.y) * blend,
          z: this.direction.z + (toTarget.z - this.direction.z) * blend,
        });
      }
    }

    const prevPos = { ...this.position };
    let nextPos: Vec3;
    let stepDist: number;
    if (this.gravity > 0) {
      this.velocity.y -= this.gravity * dt;
      nextPos = {
        x: prevPos.x + this.velocity.x * dt,
        y: prevPos.y + this.velocity.y * dt,
        z: prevPos.z + this.velocity.z * dt,
      };
      const seg = subVec3(nextPos, prevPos);
      stepDist = Math.max(1e-5, lengthVec3(seg));
      this.direction = normalizeVec3(seg);
    } else {
      stepDist = this.speed * dt;
      nextPos = {
        x: prevPos.x + this.direction.x * stepDist,
        y: prevPos.y + this.direction.y * stepDist,
        z: prevPos.z + this.direction.z * stepDist,
      };
    }

    // 1. 檢查是否撞擊敵方立體能量盾（最優先！能量盾必須真實擋下敵方投射物）
    let bestT = 2;
    let bestHit: ProjectileHitResult | null = null;

    for (const shield of shields) {
      if (!shield.active || shield.team === this.team) continue;
      const hit = intersectSegmentWithShield(prevPos, nextPos, shield, this.radius);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestHit = { type: 'shield', point: hit.point, shield };
      }
    }

    // 2. 檢查是否撞擊靜態場地碰撞體（牆壁、掩體、高台、地面）
    const worldHit = world.raycast(prevPos, this.direction, stepDist, { filter: 'movement' });
    if (worldHit && !worldHit.colliderId.startsWith('collider-wall-')) {
      const tWorld = worldHit.distance / Math.max(stepDist, 1e-6);
      if (tWorld < bestT) {
        bestT = tWorld;
        bestHit = { type: 'world', point: worldHit.point };
      }
    }
    if (nextPos.y <= 0.08) {
      const tFloor = prevPos.y > 0.08 ? (prevPos.y - 0.08) / Math.max(0.001, prevPos.y - nextPos.y) : 0;
      if (tFloor < bestT) {
        bestT = tFloor;
        bestHit = {
          type: 'world',
          point: {
            x: prevPos.x + (nextPos.x - prevPos.x) * tFloor,
            y: 0.08,
            z: prevPos.z + (nextPos.z - prevPos.z) * tFloor,
          },
        };
      }
    }

    // 3. 檢查是否命中敵方單位、雙方皆可破壞的石牆、或友軍治療目標
    for (const target of targets) {
      if (!target.alive || target.id === this.ownerId) continue;
      const isWall = target.targetKind === 'wall';
      const isAlly = !isWall && target.team === this.team;
      if (isAlly && this.healAmount <= 0) continue;
      if (isAlly && target.hp >= target.maxHp) continue;

      const hit = this.intersectSegmentWithTarget(prevPos, nextPos, target);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestHit = {
          type: isAlly ? 'ally_heal' : 'target',
          point: hit.point,
          target,
        };
      }
    }

    if (bestHit) {
      this.distanceTraveled += stepDist * Math.min(1, bestT);
      this.position = bestHit.point;
      this.alive = false;
      this.syncVisual();
      return bestHit;
    }

    this.distanceTraveled += stepDist;
    this.position = nextPos;
    if (this.distanceTraveled >= this.maxRange) {
      this.alive = false;
    }
    this.syncVisual();
    return null;
  }

  public dispose(): void {
    this.mesh.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    });
  }

  private syncVisual(): void {
    this.mesh.position.set(this.position.x, this.position.y, this.position.z);
    if (this.kind === 'arcane_orb' || this.kind === 'boulder' || this.kind === 'fire_grenade') {
      this.mesh.rotation.y += 0.18;
      this.mesh.rotation.x += 0.12;
    } else {
      const lookAt = new THREE.Vector3(
        this.position.x + this.direction.x,
        this.position.y + this.direction.y,
        this.position.z + this.direction.z
      );
      this.mesh.lookAt(lookAt);
    }
  }

  private intersectSegmentWithTarget(
    p0: Vec3,
    p1: Vec3,
    target: CombatTarget
  ): { point: Vec3; t: number } | null {
    const seg = subVec3(p1, p0);
    const len = lengthVec3(seg);
    if (len < 1e-6) return null;

    // 沿著位移線段取最接近目標中心軸的點
    const cx = target.position.x;
    const cz = target.position.z;
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const denom = dx * dx + dz * dz;
    const t =
      denom > 1e-8
        ? Math.max(0, Math.min(1, ((cx - p0.x) * dx + (cz - p0.z) * dz) / denom))
        : 0;

    const px = p0.x + seg.x * t;
    const py = p0.y + seg.y * t;
    const pz = p0.z + seg.z * t;

    const hitR = target.radius + this.radius;
    const distSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
    if (
      distSq <= hitR * hitR &&
      py >= target.position.y - this.radius &&
      py <= target.position.y + target.height + this.radius
    ) {
      return { point: { x: px, y: py, z: pz }, t };
    }
    return null;
  }
}

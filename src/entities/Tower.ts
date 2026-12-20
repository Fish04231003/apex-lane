import * as THREE from 'three';
import { LaneId, TowerSpec } from '../game/map/ArenaData';
import { CombatTarget } from '../game/types/HeroTypes';
import { cloneVec3, Team, Vec3 } from '../game/types/Team';

export interface TowerAttackEvent {
  towerId: string;
  team: Team;
  origin: Vec3;
  target: CombatTarget;
  damage: number;
  color: number;
}

/**
 * 防禦塔實體（血量、雷射攻擊、地面警戒圈、標準 MOBA 仇恨轉移邏輯）
 */
export class Tower implements CombatTarget {
  public readonly id: string;
  public readonly label: string;
  public readonly team: Team;
  public readonly targetKind = 'tower' as const;
  public readonly lane: LaneId;
  public readonly tier: 'outer' | 'inner';
  public readonly colliderId: string;
  public readonly position: Vec3;
  public readonly radius: number;
  public readonly height: number;
  public readonly attackRange: number;

  public hp: number;
  public maxHp: number;
  public alive = true;
  public stunTimer = 0;
  public slowTimer = 0;
  public slowFactor = 1;

  public outerDependency: Tower | null = null;
  public currentTargetId: string | null = null;
  public lockedOnHeroId: string | null = null;
  /** 反偷塔護盾：唯有敵方小兵進入警戒圈內時才暫時關閉 */
  public shielded = true;
  public lastProtectionWarningTime = -10;

  public readonly mesh = new THREE.Group();

  private readonly crystalMesh: THREE.Mesh;
  private readonly shaftMesh: THREE.Mesh;
  private readonly crownMesh: THREE.Mesh;
  private readonly rangeRingMesh: THREE.Mesh;
  private readonly rangeFillMesh: THREE.Mesh;
  private readonly shieldDomeGroup: THREE.Group;
  private readonly shaftMat: THREE.MeshStandardMaterial;
  private readonly baseColorHex: number;
  private readonly crystalBaseY = 7.6;

  private attackCooldown = 0;
  private hitFlashTimer = 0;
  private readonly fireInterval = 1.25;

  constructor(spec: TowerSpec) {
    this.id = spec.id;
    this.team = spec.team;
    this.lane = spec.lane;
    this.tier = spec.tier;
    this.colliderId = `collider-${spec.id}`;
    this.position = cloneVec3(spec.position);
    this.radius = spec.radius;
    this.height = spec.height;
    this.attackRange = spec.attackRange;

    const laneName = spec.lane === 'top' ? '上路' : spec.lane === 'mid' ? '中路' : '下路';
    const tierName = spec.tier === 'outer' ? '外塔' : '內塔';
    this.label = `${spec.team === 'blue' ? '藍方' : '紅方'}${laneName}${tierName}`;

    this.maxHp = spec.tier === 'outer' ? 4400 : 5600;
    this.hp = this.maxHp;

    const isBlue = spec.team === 'blue';
    this.baseColorHex = isBlue ? 0x2563eb : 0xdc2626;
    const glow = isBlue ? 0x38bdf8 : 0xff4d4f;

    this.mesh.position.set(this.position.x, 0, this.position.z);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.65,
      metalness: 0.3,
    });
    this.shaftMat = new THREE.MeshStandardMaterial({
      color: this.baseColorHex,
      roughness: 0.45,
      metalness: 0.35,
    });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: glow,
      emissive: glow,
      emissiveIntensity: 1.5,
      roughness: 0.15,
    });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.1, 1.4, 8), stoneMat);
    base.position.y = 0.7;
    base.castShadow = true;
    base.receiveShadow = true;
    this.mesh.add(base);

    this.shaftMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 4.6, 8), this.shaftMat);
    this.shaftMesh.position.y = 3.6;
    this.shaftMesh.castShadow = true;
    this.mesh.add(this.shaftMesh);

    this.crownMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.15, 0.7, 8), stoneMat);
    this.crownMesh.position.y = 6.1;
    this.crownMesh.castShadow = true;
    this.mesh.add(this.crownMesh);

    this.crystalMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), crystalMat);
    this.crystalMesh.position.y = this.crystalBaseY;
    this.mesh.add(this.crystalMesh);

    // 清晰可見的地面攻擊警戒圈
    this.rangeRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(this.attackRange - 0.3, this.attackRange, 56),
      new THREE.MeshBasicMaterial({
        color: glow,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      })
    );
    this.rangeRingMesh.rotation.x = -Math.PI / 2;
    this.rangeRingMesh.position.y = 0.05;
    this.mesh.add(this.rangeRingMesh);

    this.rangeFillMesh = new THREE.Mesh(
      new THREE.CircleGeometry(this.attackRange, 56),
      new THREE.MeshBasicMaterial({
        color: glow,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
      })
    );
    this.rangeFillMesh.rotation.x = -Math.PI / 2;
    this.rangeFillMesh.position.y = 0.04;
    this.mesh.add(this.rangeFillMesh);

    // 反偷塔立體能量護盾球罩（無敵方小兵進塔時環繞防禦塔，有小兵進塔時自動關閉！）
    this.shieldDomeGroup = new THREE.Group();
    this.shieldDomeGroup.position.y = 4.2;
    const domeColor = isBlue ? 0x38bdf8 : 0xfb7185;
    const domeShell = new THREE.Mesh(
      new THREE.SphereGeometry(3.6, 18, 14),
      new THREE.MeshBasicMaterial({
        color: domeColor,
        transparent: true,
        opacity: 0.2,
        wireframe: true,
      })
    );
    const domeCore = new THREE.Mesh(
      new THREE.SphereGeometry(3.45, 18, 14),
      new THREE.MeshBasicMaterial({
        color: domeColor,
        transparent: true,
        opacity: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const domeRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.65, 0.08, 6, 32),
      new THREE.MeshBasicMaterial({
        color: domeColor,
        transparent: true,
        opacity: 0.8,
      })
    );
    domeRing.rotation.x = Math.PI / 2;
    this.shieldDomeGroup.add(domeShell, domeCore, domeRing);
    this.mesh.add(this.shieldDomeGroup);
  }

  public isProtected(): boolean {
    return this.outerDependency !== null && this.outerDependency.alive;
  }

  public isShielded(): boolean {
    return this.alive && this.shielded;
  }

  public reset(): void {
    this.hp = this.maxHp;
    this.alive = true;
    this.shielded = true;
    this.currentTargetId = null;
    this.lockedOnHeroId = null;
    this.attackCooldown = 0;
    this.hitFlashTimer = 0;
    this.shaftMesh.visible = true;
    this.crownMesh.visible = true;
    this.crystalMesh.visible = true;
    this.rangeRingMesh.visible = true;
    this.rangeFillMesh.visible = true;
    this.shieldDomeGroup.visible = true;
    this.shaftMat.color.setHex(this.baseColorHex);
    this.shaftMat.emissive.setHex(0x000000);
  }

  public takeDamage(amount: number): number {
    if (!this.alive || amount <= 0 || this.isProtected() || this.shielded) return 0;
    const actual = Math.min(this.hp, Math.round(amount));
    this.hp = Math.max(0, this.hp - actual);
    this.hitFlashTimer = 0.12;
    if (this.hp <= 0) {
      this.setDestroyedVisuals();
    }
    return actual;
  }

  private setDestroyedVisuals(): void {
    this.alive = false;
    this.shielded = false;
    this.currentTargetId = null;
    this.lockedOnHeroId = null;
    this.shaftMesh.visible = false;
    this.crownMesh.visible = false;
    this.crystalMesh.visible = false;
    this.rangeRingMesh.visible = false;
    this.rangeFillMesh.visible = false;
    this.shieldDomeGroup.visible = false;
  }

  /**
   * 多人連線客端同步防禦塔血量、護盾球體與倒塌外觀（回傳 true 表示剛被摧毀！）
   */
  public applyNetworkState(hp: number, alive: boolean, shielded: boolean): boolean {
    const wasAlive = this.alive;
    if (hp < this.hp) this.hitFlashTimer = 0.12;
    this.hp = hp;
    if (!alive) {
      this.setDestroyedVisuals();
      return wasAlive;
    }
    this.alive = true;
    this.shielded = shielded;
    this.shaftMesh.visible = true;
    this.crownMesh.visible = true;
    this.crystalMesh.visible = true;
    this.rangeRingMesh.visible = true;
    this.rangeFillMesh.visible = true;
    this.shieldDomeGroup.visible = shielded;
    return false;
  }

  public heal(_amount: number): number {
    return 0;
  }
  public applyKnockback(_impulse: Vec3): void {}
  public applyStun(_duration: number): void {}
  public applySlow(_duration: number, _factor: number): void {}

  /**
   * 標準 MOBA 仇恨轉移：當敵方英雄在塔射程內傷害己方英雄，防禦塔立刻轉火鎖定該敵方英雄！
   */
  public notifyFriendlyHeroDamaged(attacker: CombatTarget): void {
    if (!this.alive || attacker.team === this.team || attacker.targetKind !== 'hero') return;
    if (this.isInsideRange(attacker)) {
      this.lockedOnHeroId = attacker.id;
      this.currentTargetId = attacker.id;
    }
  }

  public isInsideRange(target: CombatTarget): boolean {
    if (!target.alive) return false;
    const dist = Math.hypot(
      target.position.x - this.position.x,
      target.position.z - this.position.z
    );
    return dist <= this.attackRange + target.radius * 0.5;
  }

  public update(
    dt: number,
    elapsedSec: number,
    allTargets: CombatTarget[],
    playerId: string
  ): TowerAttackEvent | null {
    if (!this.alive) return null;

    // 視覺水晶旋轉＋受擊閃白
    this.crystalMesh.rotation.y = elapsedSec * 1.45 + (this.position.x + this.position.z) * 0.05;
    this.crystalMesh.position.y = this.crystalBaseY + Math.sin(elapsedSec * 2.3) * 0.2;

    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.hitFlashTimer > 0) {
      this.shaftMat.color.setHex(0xffffff);
      this.shaftMat.emissive.setHex(0xffffff);
      this.shaftMat.emissiveIntensity = 0.5;
    } else {
      this.shaftMat.color.setHex(this.baseColorHex);
      this.shaftMat.emissive.setHex(0x000000);
      this.shaftMat.emissiveIntensity = 0;
    }

    // 0. 更新反偷塔護盾狀態：只要有任一名存活敵方小兵進入警戒圈，護盾立刻暫時關閉！
    const hasEnemyMinionInRange = allTargets.some(
      (t) =>
        t.alive &&
        t.team !== this.team &&
        t.targetKind === 'minion' &&
        this.isInsideRange(t)
    );
    this.shielded = !hasEnemyMinionInRange;
    this.shieldDomeGroup.visible = this.shielded;
    if (this.shielded) {
      this.shieldDomeGroup.rotation.y = elapsedSec * 0.7;
    }

    // 1. 檢查原本鎖定的目標是否仍然存活且在射程內
    let target: CombatTarget | null = null;
    if (this.lockedOnHeroId) {
      const aggroHero = allTargets.find(
        (t) => t.id === this.lockedOnHeroId && t.team !== this.team && this.isInsideRange(t)
      );
      if (aggroHero) {
        target = aggroHero;
      } else {
        this.lockedOnHeroId = null;
      }
    }

    if (!target && this.currentTargetId) {
      const existing = allTargets.find(
        (t) => t.id === this.currentTargetId && t.team !== this.team && this.isInsideRange(t)
      );
      if (existing) target = existing;
    }

    // 2. 若無現有目標，依標準 MOBA 優先順序索敵：敵方小兵 > 敵方英雄
    if (!target) {
      let bestMinion: CombatTarget | null = null;
      let bestMinionDist = Infinity;
      let bestHero: CombatTarget | null = null;
      let bestHeroDist = Infinity;

      for (const candidate of allTargets) {
        if (!candidate.alive || candidate.team === this.team) continue;
        if (candidate.targetKind !== 'minion' && candidate.targetKind !== 'hero') continue;
        if (!this.isInsideRange(candidate)) continue;

        const d = Math.hypot(
          candidate.position.x - this.position.x,
          candidate.position.z - this.position.z
        );
        if (candidate.targetKind === 'minion' && d < bestMinionDist) {
          bestMinionDist = d;
          bestMinion = candidate;
        } else if (candidate.targetKind === 'hero' && d < bestHeroDist) {
          bestHeroDist = d;
          bestHero = candidate;
        }
      }

      target = bestMinion ?? bestHero;
      this.currentTargetId = target?.id ?? null;
    }

    // 若正在鎖定玩家，警戒圈內底光暈變亮提示危險！
    const fillMat = this.rangeFillMesh.material as THREE.MeshBasicMaterial;
    fillMat.opacity = target?.id === playerId ? 0.18 : 0.05;

    // 3. 雷射冷卻與發射
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (target && this.attackCooldown <= 0) {
      this.attackCooldown = this.fireInterval;
      return {
        towerId: this.id,
        team: this.team,
        origin: { x: this.position.x, y: this.crystalBaseY, z: this.position.z },
        target,
        damage: target.targetKind === 'hero' ? 145 : 105,
        color: this.team === 'blue' ? 0x38bdf8 : 0xff4d4f,
      };
    }

    return null;
  }
}

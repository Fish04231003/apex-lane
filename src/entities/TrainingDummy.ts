import * as THREE from 'three';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { CombatTarget } from '../game/types/HeroTypes';
import { cloneVec3, normalizeVec3, subVec3, Team, Vec3 } from '../game/types/Team';

export type DummyRole = 'target' | 'shooter' | 'ally';

export interface DummyFireRequest {
  origin: Vec3;
  direction: Vec3;
  ownerId: string;
  team: Team;
}

/**
 * 階段 2 專用測試木樁（支援近戰群聚測試、高台狙擊測試、與敵方射擊木樁驗證坦克擋子彈）
 */
export class TrainingDummy implements CombatTarget {
  public readonly id: string;
  public readonly label: string;
  public readonly team: Team;
  public readonly targetKind = 'hero' as const;
  public readonly role: DummyRole;
  public readonly radius = 0.62;
  public readonly height = 2.05;

  public position: Vec3;
  public readonly homePosition: Vec3;
  public velocity: Vec3 = { x: 0, y: 0, z: 0 };
  public hp: number;
  public maxHp: number;
  public alive = true;
  public stunTimer = 0;
  public slowTimer = 0;
  public slowFactor = 1;

  public readonly mesh = new THREE.Group();

  private respawnTimer = 0;
  private hitFlashTimer = 0;
  private fireCooldown = 1.2;
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private readonly baseColorHex: number;
  private readonly stunRing: THREE.Mesh;
  private readonly barrelGroup: THREE.Group | null = null;
  private grounded = true;

  constructor(
    id: string,
    label: string,
    team: Team,
    role: DummyRole,
    position: Vec3,
    maxHp = 600
  ) {
    this.id = id;
    this.label = label;
    this.team = team;
    this.role = role;
    this.position = cloneVec3(position);
    this.homePosition = cloneVec3(position);
    this.maxHp = maxHp;
    this.hp = maxHp;

    this.baseColorHex =
      team === 'blue' ? 0x2563eb : role === 'shooter' ? 0xe11d48 : 0xdc2626;

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: this.baseColorHex,
      roughness: 0.48,
      metalness: 0.2,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.6,
    });
    const glowColor =
      team === 'blue' ? 0x38bdf8 : role === 'shooter' ? 0xfb923c : 0xf87171;
    const glowMat = new THREE.MeshStandardMaterial({
      color: glowColor,
      emissive: glowColor,
      emissiveIntensity: 1.3,
    });

    // 底座
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 0.25, 10), darkMat);
    stand.position.y = 0.125;
    stand.castShadow = true;
    this.mesh.add(stand);

    // 柱身
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.7, 8), darkMat);
    post.position.y = 0.55;
    this.mesh.add(post);

    // 木樁胸甲靶身
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.85, 0.55), this.bodyMat);
    torso.position.y = 1.25;
    torso.castShadow = true;
    this.mesh.add(torso);

    // 胸前靶心環
    const bullseye = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.26, 16), glowMat);
    bullseye.position.set(0, 1.25, 0.29);
    const bullseyeBack = bullseye.clone();
    bullseyeBack.rotation.y = Math.PI;
    bullseyeBack.position.z = -0.29;
    this.mesh.add(bullseye, bullseyeBack);

    // 頭部
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), glowMat);
    head.position.y = 1.9;
    head.castShadow = true;
    this.mesh.add(head);

    // 若為射擊砲台木樁，加上發光砲管
    if (role === 'shooter') {
      this.barrelGroup = new THREE.Group();
      this.barrelGroup.position.set(0, 1.45, 0);
      const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.15, 8), darkMat);
      cannon.rotation.x = Math.PI / 2;
      cannon.position.z = 0.55;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), glowMat);
      tip.position.z = 1.15;
      this.barrelGroup.add(cannon, tip);
      this.mesh.add(this.barrelGroup);
    }

    // 暈眩光環（受裂地重擊暈眩時於頭頂旋轉顯示）
    this.stunRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.055, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    this.stunRing.rotation.x = Math.PI / 2;
    this.stunRing.position.y = 2.32;
    this.stunRing.visible = false;
    this.mesh.add(this.stunRing);

    this.mesh.position.set(this.position.x, this.position.y, this.position.z);
  }

  public takeDamage(amount: number): number {
    if (!this.alive || amount <= 0) return 0;
    const actual = Math.min(this.hp, Math.round(amount));
    this.hp = Math.max(0, this.hp - actual);
    this.hitFlashTimer = 0.14;
    if (this.hp <= 0) {
      this.alive = false;
      this.respawnTimer = 3.0;
      this.stunTimer = 0;
      this.slowTimer = 0;
      this.slowFactor = 1;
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
    if (!this.alive) return;
    this.velocity.x += impulse.x;
    this.velocity.y += impulse.y;
    this.velocity.z += impulse.z;
    if (impulse.y > 0.2) this.grounded = false;
  }

  public applyStun(duration: number): void {
    if (!this.alive) return;
    this.stunTimer = Math.max(this.stunTimer, duration);
  }

  public applySlow(duration: number, factor: number): void {
    if (!this.alive) return;
    this.slowTimer = Math.max(this.slowTimer, duration);
    this.slowFactor = Math.min(this.slowFactor, factor);
  }

  public update(
    dt: number,
    world: CollisionWorld,
    potentialTargets: CombatTarget[]
  ): DummyFireRequest | null {
    // 死亡倒地與 3 秒自動滿血重生
    if (!this.alive) {
      this.respawnTimer -= dt;
      this.mesh.rotation.x = Math.min(Math.PI / 2, this.mesh.rotation.x + dt * 6);
      if (this.respawnTimer <= 0) {
        this.alive = true;
        this.hp = this.maxHp;
        this.position = cloneVec3(this.homePosition);
        this.velocity = { x: 0, y: 0, z: 0 };
        this.mesh.rotation.x = 0;
      }
      this.mesh.position.set(this.position.x, this.position.y, this.position.z);
      return null;
    }

    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.stunTimer > 0) this.stunTimer = Math.max(0, this.stunTimer - dt);
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
      if (this.slowTimer <= 0) this.slowFactor = 1;
    }

    // 物理擊退阻尼與緩慢歸位（讓擊退手感明確且不會把木樁打不見）
    const drag = Math.exp(-6 * dt);
    this.velocity.x *= drag;
    this.velocity.z *= drag;
    this.velocity.y -= 26 * dt;

    // 擊退結束後若偏離原位且未暈眩，緩慢滑回原點
    const speedHoriz = Math.hypot(this.velocity.x, this.velocity.z);
    if (speedHoriz < 0.8 && this.stunTimer <= 0) {
      const dx = this.homePosition.x - this.position.x;
      const dz = this.homePosition.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const returnSpeed = 2.6 * this.slowFactor;
        this.velocity.x = (dx / dist) * returnSpeed;
        this.velocity.z = (dz / dist) * returnSpeed;
      }
    }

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

    // 視覺顏色回饋（受擊閃白 > 寒霜減速冰藍 > 原色）
    if (this.hitFlashTimer > 0) {
      this.bodyMat.color.setHex(0xffffff);
      this.bodyMat.emissive.setHex(0xffffff);
      this.bodyMat.emissiveIntensity = 0.7;
    } else if (this.slowTimer > 0) {
      this.bodyMat.color.setHex(0x38bdf8);
      this.bodyMat.emissive.setHex(0x0284c7);
      this.bodyMat.emissiveIntensity = 0.45;
    } else {
      this.bodyMat.color.setHex(this.baseColorHex);
      this.bodyMat.emissive.setHex(0x000000);
      this.bodyMat.emissiveIntensity = 0;
    }

    this.stunRing.visible = this.stunTimer > 0;
    if (this.stunRing.visible) {
      this.stunRing.rotation.z += dt * 7;
    }

    this.mesh.position.set(this.position.x, this.position.y, this.position.z);

    // 敵方射擊測試木樁：定期朝最近的藍方目標開火（供玩家測試坦克能量盾擋子彈！）
    if (this.role === 'shooter' && this.stunTimer <= 0) {
      let nearest: CombatTarget | null = null;
      let nearestDist = 28;
      for (const t of potentialTargets) {
        if (!t.alive || t.team === this.team) continue;
        const d = Math.hypot(
          t.position.x - this.position.x,
          t.position.z - this.position.z
        );
        if (d < nearestDist) {
          nearestDist = d;
          nearest = t;
        }
      }

      if (nearest && this.barrelGroup) {
        const aimPt: Vec3 = {
          x: nearest.position.x,
          y: nearest.position.y + 1.25,
          z: nearest.position.z,
        };
        const muzzle: Vec3 = {
          x: this.position.x,
          y: this.position.y + 1.45,
          z: this.position.z,
        };
        const dir = normalizeVec3(subVec3(aimPt, muzzle));
        this.barrelGroup.lookAt(aimPt.x, aimPt.y, aimPt.z);

        const fireInterval = this.slowTimer > 0 ? 1.85 : 1.1;
        this.fireCooldown -= dt;
        if (this.fireCooldown <= 0) {
          this.fireCooldown = fireInterval;
          return {
            origin: {
              x: muzzle.x + dir.x * 1.1,
              y: muzzle.y + dir.y * 1.1,
              z: muzzle.z + dir.z * 1.1,
            },
            direction: dir,
            ownerId: this.id,
            team: this.team,
          };
        }
      }
    }

    return null;
  }
}

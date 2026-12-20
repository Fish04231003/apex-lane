import * as THREE from 'three';
import { CoreSpec } from '../game/map/ArenaData';
import { CombatTarget } from '../game/types/HeroTypes';
import { cloneVec3, Team, Vec3 } from '../game/types/Team';
import { Tower } from './Tower';

/**
 * 雙方主堡實體（摧毀敵方主堡即獲勝；需先摧毀任意一路內塔才可造成傷害）
 */
export class Core implements CombatTarget {
  public readonly id: string;
  public readonly label: string;
  public readonly team: Team;
  public readonly targetKind = 'core' as const;
  public readonly position: Vec3;
  public readonly radius: number;
  public readonly height: number;

  public hp = 9000;
  public maxHp = 9000;
  public alive = true;
  public stunTimer = 0;
  public slowTimer = 0;
  public slowFactor = 1;
  public innerTowers: Tower[] = [];

  public readonly mesh = new THREE.Group();
  private readonly crystalMesh: THREE.Mesh;
  private readonly crystalMat: THREE.MeshStandardMaterial;
  private readonly ringMesh: THREE.Mesh;
  private readonly glowHex: number;
  private hitFlashTimer = 0;

  constructor(spec: CoreSpec) {
    this.id = spec.id;
    this.team = spec.team;
    this.label = spec.team === 'blue' ? '藍方主堡 (Core)' : '紅方主堡 (Core)';
    this.position = cloneVec3(spec.position);
    this.radius = spec.radius;
    this.height = spec.height;

    const isBlue = spec.team === 'blue';
    const primary = isBlue ? 0x1d4ed8 : 0xb91c1c;
    this.glowHex = isBlue ? 0x60a5fa : 0xf87171;

    this.mesh.position.set(this.position.x, 0, this.position.z);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(2.9, 3.5, 1.8, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.4 })
    );
    pedestal.position.y = 0.9;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    this.mesh.add(pedestal);

    this.ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.24, 8, 24),
      new THREE.MeshStandardMaterial({
        color: primary,
        emissive: primary,
        emissiveIntensity: 0.95,
      })
    );
    this.ringMesh.rotation.x = Math.PI / 2;
    this.ringMesh.position.y = 2.2;
    this.mesh.add(this.ringMesh);

    this.crystalMat = new THREE.MeshStandardMaterial({
      color: this.glowHex,
      emissive: this.glowHex,
      emissiveIntensity: 1.65,
      roughness: 0.1,
      metalness: 0.2,
    });
    this.crystalMesh = new THREE.Mesh(new THREE.OctahedronGeometry(2.3, 0), this.crystalMat);
    this.crystalMesh.scale.set(0.85, 1.5, 0.85);
    this.crystalMesh.position.y = 5.4;
    this.crystalMesh.castShadow = true;
    this.mesh.add(this.crystalMesh);

    const coreLight = new THREE.PointLight(this.glowHex, 4.0, 28);
    coreLight.position.y = 5.5;
    this.mesh.add(coreLight);
  }

  /**
   * 若己方三路內塔皆存活，主堡處於無敵護盾保護狀態
   */
  public isProtected(): boolean {
    if (this.innerTowers.length === 0) return false;
    return this.innerTowers.every((t) => t.alive);
  }

  public reset(): void {
    this.hp = this.maxHp;
    this.alive = true;
    this.hitFlashTimer = 0;
    this.crystalMesh.visible = true;
    this.ringMesh.visible = true;
  }

  public takeDamage(amount: number): number {
    if (!this.alive || amount <= 0 || this.isProtected()) return 0;
    const actual = Math.min(this.hp, Math.round(amount));
    this.hp = Math.max(0, this.hp - actual);
    this.hitFlashTimer = 0.14;
    if (this.hp <= 0) {
      this.alive = false;
      this.crystalMesh.visible = false;
      this.ringMesh.visible = false;
    }
    return actual;
  }

  public applyNetworkState(hp: number, alive: boolean): boolean {
    const wasAlive = this.alive;
    if (hp < this.hp) this.hitFlashTimer = 0.14;
    this.hp = hp;
    this.alive = alive;
    this.crystalMesh.visible = alive;
    this.ringMesh.visible = alive;
    return wasAlive && !alive;
  }

  public heal(_amount: number): number {
    return 0;
  }
  public applyKnockback(_impulse: Vec3): void {}
  public applyStun(_duration: number): void {}
  public applySlow(_duration: number, _factor: number): void {}

  public update(dt: number, elapsedSec: number): void {
    if (!this.alive) return;
    this.crystalMesh.rotation.y = elapsedSec * 0.9;
    this.crystalMesh.position.y = 5.4 + Math.sin(elapsedSec * 2.0) * 0.24;

    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.hitFlashTimer > 0) {
      this.crystalMat.color.setHex(0xffffff);
      this.crystalMat.emissive.setHex(0xffffff);
    } else {
      this.crystalMat.color.setHex(this.glowHex);
      this.crystalMat.emissive.setHex(this.glowHex);
    }
  }
}

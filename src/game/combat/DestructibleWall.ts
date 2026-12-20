import * as THREE from 'three';
import { BoxCollider } from '../map/ArenaData';
import { CombatTarget } from '../types/HeroTypes';
import { Team, Vec3 } from '../types/Team';

/**
 * 泰坦 Q 技能召喚之可破壞石頭牆壁（雙方英雄與小兵皆可攻擊破壞，同時真實阻擋移動與彈道！）
 */
export class DestructibleWall implements CombatTarget {
  public readonly id: string;
  public readonly colliderId: string;
  public readonly label = '泰坦岩壁';
  public readonly team: Team;
  public readonly targetKind = 'wall' as const;
  public readonly position: Vec3;
  public readonly radius = 3.0;
  public readonly height = 3.6;
  public readonly yaw: number;
  public readonly box: BoxCollider;
  public readonly mesh: THREE.Group;

  public hp = 700;
  public maxHp = 700;
  public alive = true;
  public remaining = 6.5;
  public stunTimer = 0;
  public slowTimer = 0;
  public slowFactor = 1;

  constructor(id: string, team: Team, center: Vec3, yaw: number) {
    this.id = id;
    this.colliderId = `collider-wall-${id}`;
    this.team = team;
    this.position = { x: center.x, y: center.y, z: center.z };
    // 對齊至最近的 X 或 Z 軸，確保視覺岩牆與 AABB 物理碰撞箱 100% 精準一致
    const wideAlongX = Math.abs(Math.cos(yaw)) >= Math.abs(Math.sin(yaw));
    this.yaw = wideAlongX ? 0 : Math.PI / 2;
    const halfX = wideAlongX ? 3.2 : 0.65;
    const halfZ = wideAlongX ? 0.65 : 3.2;

    this.box = {
      id: this.colliderId,
      min: { x: center.x - halfX, y: center.y, z: center.z - halfZ },
      max: { x: center.x + halfX, y: center.y + this.height, z: center.z + halfZ },
      kind: 'cover',
      team,
      blocksMovement: true,
      blocksCamera: true,
    };

    this.mesh = new THREE.Group();
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.9,
      metalness: 0.12,
    });
    const darkStoneMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.95,
    });
    const runeMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x14b8a6,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });

    // 5 根高低錯落的不規則玄武岩巨柱組成岩牆
    const pillarOffsets = [-2.4, -1.2, 0, 1.2, 2.4];
    const pillarHeights = [3.1, 3.55, 3.75, 3.45, 3.0];
    for (let i = 0; i < pillarOffsets.length; i++) {
      const h = pillarHeights[i];
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(1.32, h, 1.28),
        i % 2 === 0 ? stoneMat : darkStoneMat
      );
      pillar.position.set(pillarOffsets[i], h / 2, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.mesh.add(pillar);
    }

    const runeBar = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.2, 1.34), runeMat);
    runeBar.position.set(0, 1.8, 0);
    this.mesh.add(runeBar);

    this.mesh.position.set(center.x, center.y, center.z);
    this.mesh.rotation.y = this.yaw;
  }

  public takeDamage(amount: number): number {
    if (!this.alive || amount <= 0) return 0;
    const dealt = Math.min(this.hp, Math.round(amount));
    this.hp -= dealt;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
    return dealt;
  }

  public heal(): number {
    return 0;
  }

  public applyKnockback(): void {
    // 岩壁不可擊退
  }

  public applyStun(): void {
    // 岩壁不受控制
  }

  public applySlow(): void {
    // 岩壁不受減速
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
}

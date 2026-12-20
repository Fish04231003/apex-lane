import * as THREE from 'three';
import { Hero } from './Hero';
import { BoxCollider } from '../game/map/ArenaData';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { clamp, Team, Vec3 } from '../game/types/Team';

export type PayloadStatus = 'idle' | 'pushing' | 'contested' | 'rollback' | 'arrived';

export interface PayloadStepResult {
  checkpointJustReached: boolean;
  arrived: boolean;
}

/**
 * 護送推進模式專用：3D 懸浮裝甲能源運載車 (Payload Cart)
 * - 沿軌道多拐點與上下坡平滑行進，車身會依坡度真實抬頭／低頭貼合斜坡！
 * - 內建半徑 7.5m 發光地面推進圈（攻方人數加速、守方入圈觸發 CONTESTED 爭奪、無人 4s 緩慢倒退）
 * - 註冊真實動態移動碰撞箱，實戰中可直接當作「移動掩體」擋子彈與視線！
 */
export class PayloadCart {
  public readonly colliderId = 'collider-payload-cart';
  public readonly mesh = new THREE.Group();
  public readonly captureRadius = 7.5;

  public position: Vec3 = { x: 0, y: 0, z: 0 };
  public yaw = 0;
  public pitch = 0;
  public progress = 0; // 0..1
  public checkpointReached = false;
  public status: PayloadStatus = 'idle';
  public attackersNear = 0;
  public defendersNear = 0;

  private readonly track: Vec3[];
  private readonly cumLengths: number[] = [];
  private readonly totalLength: number;
  public readonly checkpointRatio: number;
  private idleTimer = 0;

  private readonly bodyPivot = new THREE.Group();
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly coreMat: THREE.MeshStandardMaterial;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly coreCrystal: THREE.Mesh;

  constructor(track: Vec3[], checkpointRatio = 0.48) {
    this.track = track.length >= 2 ? track : [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -20 }];
    this.checkpointRatio = checkpointRatio;

    let acc = 0;
    this.cumLengths.push(0);
    for (let i = 1; i < this.track.length; i++) {
      const a = this.track[i - 1];
      const b = this.track[i];
      acc += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      this.cumLengths.push(acc);
    }
    this.totalLength = Math.max(1, acc);

    // 1. 建構 3D 懸浮裝甲能源運載車模型
    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.55,
      roughness: 0.32,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.4,
      roughness: 0.48,
    });
    this.coreMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    this.beaconMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // 底盤＋裝甲外殼（長 3.6m × 寬 2.3m × 高 1.65m，完美半身／全身掩體）
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.72, 3.6), chassisMat);
    base.position.y = 0.62;
    base.castShadow = true;
    base.receiveShadow = true;

    const upper = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.68, 2.5), armorMat);
    upper.position.set(0, 1.25, -0.15);
    upper.castShadow = true;

    // 前方裝甲防撞犁（讓人一眼看出車頭朝向！）
    const prow = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 0.55), armorMat);
    prow.position.set(0, 0.72, -1.95);
    prow.rotation.x = 0.28;

    // 四角懸浮推進器光環
    const thrusterGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.16, 12);
    const thrusterMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    for (const [tx, tz] of [
      [-1.05, -1.3],
      [1.05, -1.3],
      [-1.05, 1.3],
      [1.05, 1.3],
    ]) {
      const th = new THREE.Mesh(thrusterGeo, thrusterMat);
      th.position.set(tx, 0.24, tz);
      this.bodyPivot.add(th);
    }

    // 車頂懸浮旋轉能源晶體＋高空識別光柱
    this.coreCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), this.coreMat);
    this.coreCrystal.position.set(0, 2.25, 0);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.45, 7.5, 12, 1, true), this.beaconMat);
    beacon.position.set(0, 5.2, 0);

    this.bodyPivot.add(base, upper, prow, this.coreCrystal, beacon);

    // 地面半徑 7.5m 推進／爭奪光環
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const groundRing = new THREE.Mesh(
      new THREE.RingGeometry(this.captureRadius - 0.32, this.captureRadius, 48),
      this.ringMat
    );
    groundRing.rotation.x = -Math.PI / 2;
    groundRing.position.y = 0.12;

    this.mesh.add(this.bodyPivot, groundRing);
    this.sampleAtProgress(0);
    this.syncVisual(0, 'blue');
  }

  public getTotalLength(): number {
    return this.totalLength;
  }

  public reset(world?: CollisionWorld): void {
    this.progress = 0;
    this.checkpointReached = false;
    this.status = 'idle';
    this.attackersNear = 0;
    this.defendersNear = 0;
    this.idleTimer = 0;
    this.sampleAtProgress(0);
    if (world) this.syncCollider(world);
  }

  public getTrackPointAt(ratio: number): Vec3 {
    const clamped = clamp(ratio, 0, 1);
    const dist = clamped * this.totalLength;
    for (let i = 1; i < this.cumLengths.length; i++) {
      if (dist <= this.cumLengths[i] || i === this.cumLengths.length - 1) {
        const segStart = this.cumLengths[i - 1];
        const segLen = Math.max(1e-4, this.cumLengths[i] - segStart);
        const t = clamp((dist - segStart) / segLen, 0, 1);
        const a = this.track[i - 1];
        const b = this.track[i];
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
        };
      }
    }
    return { ...this.track[0] };
  }

  private sampleAtProgress(ratio: number): void {
    const clamped = clamp(ratio, 0, 1);
    const dist = clamped * this.totalLength;
    for (let i = 1; i < this.cumLengths.length; i++) {
      if (dist <= this.cumLengths[i] || i === this.cumLengths.length - 1) {
        const segStart = this.cumLengths[i - 1];
        const segLen = Math.max(1e-4, this.cumLengths[i] - segStart);
        const t = clamp((dist - segStart) / segLen, 0, 1);
        const a = this.track[i - 1];
        const b = this.track[i];
        this.position = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
        };
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const horiz = Math.max(1e-4, Math.hypot(dx, dz));
        // 車頭朝向沿著軌道切線方向（-Z 為 yaw=0）
        this.yaw = Math.atan2(-dx, -dz);
        // 上坡時車頭抬起（+pitch），下坡時車頭下壓（-pitch）！
        this.pitch = Math.atan2(dy, horiz);
        break;
      }
    }
  }

  public syncCollider(world: CollisionWorld): void {
    // 依當前車體位置更新動態碰撞箱（可當作移動掩體擋子彈與視線！）
    const halfX = 1.35;
    const halfZ = 1.35;
    const box: BoxCollider = {
      id: this.colliderId,
      min: {
        x: this.position.x - halfX,
        y: this.position.y,
        z: this.position.z - halfZ,
      },
      max: {
        x: this.position.x + halfX,
        y: this.position.y + 1.85,
        z: this.position.z + halfZ,
      },
      kind: 'cover',
      blocksMovement: true,
      blocksCamera: true,
    };
    world.addDynamicBox(box);
  }

  public update(
    dt: number,
    attackerTeam: Team,
    allHeroes: Hero[],
    world: CollisionWorld
  ): PayloadStepResult {
    if (this.progress >= 1) {
      this.status = 'arrived';
      this.syncCollider(world);
      return { checkpointJustReached: false, arrived: true };
    }

    let atk = 0;
    let def = 0;
    for (const h of allHeroes) {
      if (!h.alive) continue;
      const d = Math.hypot(h.position.x - this.position.x, h.position.z - this.position.z);
      const dy = Math.abs(h.position.y - this.position.y);
      if (d <= this.captureRadius && dy <= 3.6) {
        if (h.team === attackerTeam) {
          atk += 1;
          // 護送獎勵：攻方站在運載車旁獲得輕微戰地補給（+15 HP/s），激勵團戰圍繞車體開打！
          if (h.hp < h.maxHp) {
            h.heal(15 * dt);
          }
        } else {
          def += 1;
        }
      }
    }

    this.attackersNear = atk;
    this.defendersNear = def;

    const minProgress = this.checkpointReached ? this.checkpointRatio : 0;
    let deltaDist = 0;

    if (atk > 0 && def > 0) {
      this.status = 'contested';
      this.idleTimer = 0;
    } else if (atk > 0) {
      this.status = 'pushing';
      this.idleTimer = 0;
      const mult = atk === 1 ? 1.0 : atk === 2 ? 1.25 : 1.45;
      deltaDist = 5.2 * mult * dt;
    } else {
      this.idleTimer += dt;
      if (this.idleTimer >= 4.0 && this.progress > minProgress + 0.001) {
        this.status = 'rollback';
        deltaDist = -1.75 * dt;
      } else {
        this.status = 'idle';
      }
    }

    if (deltaDist !== 0) {
      this.progress = clamp(this.progress + deltaDist / this.totalLength, minProgress, 1);
      this.sampleAtProgress(this.progress);
    }

    let checkpointJustReached = false;
    if (!this.checkpointReached && this.progress >= this.checkpointRatio) {
      this.checkpointReached = true;
      checkpointJustReached = true;
    }

    const arrived = this.progress >= 1;
    if (arrived) {
      this.status = 'arrived';
    }

    this.syncCollider(world);
    return { checkpointJustReached, arrived };
  }

  public applyNetworkState(
    progress: number,
    status: PayloadStatus,
    attackersNear: number,
    defendersNear: number,
    checkpointReached: boolean,
    world: CollisionWorld
  ): void {
    this.progress = clamp(progress, 0, 1);
    this.status = status;
    this.attackersNear = attackersNear;
    this.defendersNear = defendersNear;
    this.checkpointReached = checkpointReached;
    this.sampleAtProgress(this.progress);
    this.syncCollider(world);
  }

  public syncVisual(elapsedSec: number, attackerTeam: Team): void {
    this.mesh.position.set(this.position.x, this.position.y, this.position.z);
    this.bodyPivot.rotation.order = 'YXZ';
    this.bodyPivot.rotation.y = this.yaw;
    this.bodyPivot.rotation.x = this.pitch;
    this.bodyPivot.position.y = Math.sin(elapsedSec * 3.6) * 0.06;

    this.coreCrystal.rotation.y = elapsedSec * 2.2;
    this.coreCrystal.position.y = 2.25 + Math.sin(elapsedSec * 4.2) * 0.1;

    const atkColor = attackerTeam === 'blue' ? 0x38bdf8 : 0xf87171;
    const visualColor =
      this.status === 'contested'
        ? 0xfacc15
        : this.status === 'rollback'
          ? 0xf97316
          : this.status === 'pushing'
            ? 0x4ade80
            : atkColor;
    this.ringMat.color.setHex(visualColor);
    this.coreMat.color.setHex(visualColor);
    this.coreMat.emissive.setHex(visualColor);
    this.beaconMat.color.setHex(visualColor);
    this.ringMat.opacity =
      this.status === 'contested'
        ? 0.55 + Math.sin(elapsedSec * 14) * 0.25
        : this.status === 'pushing'
          ? 0.62
          : 0.38;
  }

  public dispose(): void {
    this.mesh.traverse((c) => {
      if (c instanceof THREE.Mesh) {
        c.geometry.dispose();
        if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
        else c.material.dispose();
      }
    });
  }
}

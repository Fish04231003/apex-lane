import * as THREE from 'three';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { normalizeVec3, Vec3 } from '../game/types/Team';

/**
 * 第三人稱越肩攝影機（含射線防穿牆碰撞檢測）
 */
export class ThirdPersonCamera {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly pivotHeight = 1.85;
  private readonly shoulderOffsetRight = 1.1;
  private readonly baseFov = 65;
  private readonly zoomFov = 42;
  private readonly desiredDistance = 5.4;
  private readonly zoomDistance = 3.2;
  private readonly minDistance = 0.85;
  private readonly wallPadding = 0.35;

  private currentDistance = 5.4;
  private zoomFactor = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(65, aspect, 0.1, 320);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * 取得畫面正中央發出的世界空間瞄準射線（供射手準星射擊與法師地板落點計算）
   */
  public getAimRay(): { origin: Vec3; direction: Vec3 } {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    return {
      origin: {
        x: this.camera.position.x,
        y: this.camera.position.y,
        z: this.camera.position.z,
      },
      direction: { x: dir.x, y: dir.y, z: dir.z },
    };
  }

  /**
   * 依據角色座標、視角角度與物理世界碰撞更新鏡頭位置（含狙擊平滑拉近與防穿牆）
   */
  public update(
    targetPos: Vec3,
    aimYaw: number,
    aimPitch: number,
    world: CollisionWorld,
    dt: number,
    targetZoom = 0
  ): void {
    // 狙擊平滑縮放（鷹眼右鍵蓄力拉近鏡頭）
    const zoomBlend = 1 - Math.exp(-12 * dt);
    this.zoomFactor += (targetZoom - this.zoomFactor) * zoomBlend;
    const nextFov = this.baseFov + (this.zoomFov - this.baseFov) * this.zoomFactor;
    if (Math.abs(this.camera.fov - nextFov) > 0.05) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    const cosPitch = Math.cos(aimPitch);
    const lookDir: Vec3 = {
      x: -Math.sin(aimYaw) * cosPitch,
      y: Math.sin(aimPitch),
      z: -Math.cos(aimYaw) * cosPitch,
    };

    const rightDir: Vec3 = {
      x: Math.cos(aimYaw),
      y: 0,
      z: -Math.sin(aimYaw),
    };

    // 1. 基準點：角色頭頸部位置
    const headOrigin: Vec3 = {
      x: targetPos.x,
      y: targetPos.y + this.pivotHeight,
      z: targetPos.z,
    };

    // 2. 向右偏移至越肩樞軸（先檢測右側是否有牆，避免樞軸穿進牆壁）
    const wantedShoulder = this.shoulderOffsetRight - 0.25 * this.zoomFactor;
    let actualShoulderOffset = wantedShoulder;
    const shoulderHit = world.raycast(
      headOrigin,
      rightDir,
      wantedShoulder + this.wallPadding,
      { filter: 'camera' }
    );
    if (shoulderHit) {
      actualShoulderOffset = Math.max(0.15, shoulderHit.distance - this.wallPadding);
    }

    const shoulderPivot: Vec3 = {
      x: headOrigin.x + rightDir.x * actualShoulderOffset,
      y: headOrigin.y,
      z: headOrigin.z + rightDir.z * actualShoulderOffset,
    };

    // 3. 從越肩樞軸往鏡頭後方發射射線做防穿牆檢測
    const backDir = normalizeVec3({
      x: -lookDir.x,
      y: -lookDir.y,
      z: -lookDir.z,
    });

    const wantedDist =
      this.desiredDistance + (this.zoomDistance - this.desiredDistance) * this.zoomFactor;
    let targetDistance = wantedDist;
    const armHit = world.raycast(
      shoulderPivot,
      backDir,
      wantedDist + this.wallPadding,
      { filter: 'camera' }
    );
    if (armHit) {
      targetDistance = Math.max(this.minDistance, armHit.distance - this.wallPadding);
    }

    // 碰到牆壁時立刻拉近（避免哪怕一幀穿牆）；離開牆壁時平滑退回
    if (targetDistance < this.currentDistance) {
      this.currentDistance = targetDistance;
    } else {
      const blend = 1 - Math.exp(-10 * dt);
      this.currentDistance += (targetDistance - this.currentDistance) * blend;
    }

    const camX = shoulderPivot.x + backDir.x * this.currentDistance;
    const camY = Math.max(0.35, shoulderPivot.y + backDir.y * this.currentDistance);
    const camZ = shoulderPivot.z + backDir.z * this.currentDistance;

    this.camera.position.set(camX, camY, camZ);

    const lookAtPoint = {
      x: shoulderPivot.x + lookDir.x * 30,
      y: shoulderPivot.y + lookDir.y * 30,
      z: shoulderPivot.z + lookDir.z * 30,
    };
    this.camera.lookAt(lookAtPoint.x, lookAtPoint.y, lookAtPoint.z);
  }
}

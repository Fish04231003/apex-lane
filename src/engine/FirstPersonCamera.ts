import * as THREE from 'three';
import { ArenaDefinition } from '../game/map/ArenaData';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { Vec3 } from '../game/types/Team';
import { FirstPersonViewmodel, ViewmodelState } from './FirstPersonViewmodel';

/**
 * 全程第一人稱攝影機（FPS 眼部高度、狙擊縮放、速度動態 FOV + 獨立 Viewmodel 武器渲染層）
 */
export class FirstPersonCamera {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly viewmodel: FirstPersonViewmodel;

  private readonly eyeHeight = 1.68;
  private readonly baseFov = 76;
  private readonly sniperFov = 42;
  private readonly sprintFov = 84;

  private zoomFactor = 0;
  private sprintFactor = 0;
  private bobPhase = 0;
  private prevYaw = 0;
  private prevPitch = 0;
  private spectateInit = false;
  private readonly spectatePos = new THREE.Vector3();
  private readonly spectateLook = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.08, 420);
    this.camera.rotation.order = 'YXZ';
    this.viewmodel = new FirstPersonViewmodel(aspect);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.viewmodel.setAspect(aspect);
  }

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

  public update(
    targetPos: Vec3,
    aimYaw: number,
    aimPitch: number,
    dt: number,
    targetZoom: number,
    sprintBoost: boolean,
    vmBase: Omit<ViewmodelState, 'yawDelta' | 'pitchDelta'>,
    shakeTimer = 0,
    shakeIntensity = 1.0,
    screenShakeEnabled = true
  ): void {
    const blend = 1 - Math.exp(-12 * dt);
    this.zoomFactor += (targetZoom - this.zoomFactor) * blend;
    this.sprintFactor += ((sprintBoost ? 1 : 0) - this.sprintFactor) * blend;

    const targetFov =
      this.baseFov +
      (this.sniperFov - this.baseFov) * this.zoomFactor +
      (this.sprintFov - this.baseFov) * this.sprintFactor * (1 - this.zoomFactor);

    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    let bobY = 0;
    if (vmBase.grounded && vmBase.moveSpeed > 0.6) {
      this.bobPhase += dt * Math.min(13, vmBase.moveSpeed * 0.9);
      bobY = Math.sin(this.bobPhase * 2) * 0.032 * (1 - this.zoomFactor * 0.75);
    }

    // 受擊依傷害比例震動 ＋ E 大招啟動震撼微震動（遵守設定開關）
    let shakeX = 0;
    let shakeY = 0;
    let shakeRoll = 0;
    if (screenShakeEnabled && shakeTimer > 0) {
      const decay = Math.min(1, shakeTimer / 0.32);
      const mag = Math.min(0.42, decay * 0.14 * Math.max(0.25, shakeIntensity));
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
      shakeRoll = (Math.random() - 0.5) * mag * 0.34;
    }

    this.spectateInit = false;
    this.camera.position.set(
      targetPos.x + shakeX,
      targetPos.y + this.eyeHeight + bobY + shakeY,
      targetPos.z
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = aimYaw;
    this.camera.rotation.x = aimPitch;
    this.camera.rotation.z = shakeRoll;

    const yawDelta = aimYaw - this.prevYaw;
    const pitchDelta = aimPitch - this.prevPitch;
    this.prevYaw = aimYaw;
    this.prevPitch = aimPitch;

    this.viewmodel.update(dt, {
      ...vmBase,
      yawDelta,
      pitchDelta,
    });
  }

  /**
   * 死亡瞬間（前 1.6 秒）：緩緩拉離自己倒地碎裂位置的震撼死亡鏡頭！
   */
  public updateDeathPullback(
    deathPos: Vec3,
    deathYaw: number,
    deathElapsed: number,
    world: CollisionWorld,
    dt: number
  ): void {
    this.spectateInit = false;
    if (Math.abs(this.camera.fov - 82) > 0.1) {
      this.camera.fov += (82 - this.camera.fov) * (1 - Math.exp(-5 * dt));
      this.camera.updateProjectionMatrix();
    }
    const progress = Math.min(1, deathElapsed / 1.6);
    const fx = -Math.sin(deathYaw);
    const fz = -Math.cos(deathYaw);
    const anchor: Vec3 = { x: deathPos.x, y: deathPos.y + 1.1, z: deathPos.z };
    const dist = 1.8 + progress * 4.4;
    const height = 1.2 + progress * 2.6;
    const dx = -fx * dist;
    const dz = -fz * dist;
    const mag = Math.hypot(dx, height, dz);
    const rayDir = { x: dx / mag, y: height / mag, z: dz / mag };
    const wallHit = world.raycast(anchor, rayDir, mag, { filter: 'movement' });
    const safeDist = wallHit ? Math.max(0.9, wallHit.distance - 0.45) : mag;

    this.camera.position.set(
      anchor.x + rayDir.x * safeDist,
      anchor.y + rayDir.y * safeDist,
      anchor.z + rayDir.z * safeDist
    );
    this.camera.lookAt(anchor.x, anchor.y, anchor.z);
  }

  /**
   * 死亡觀戰模式：第三人稱防穿牆追隨鏡頭，平滑跟隨擊殺者或存活隊友！
   */
  public updateSpectate(
    targetPos: Vec3,
    targetYaw: number,
    world: CollisionWorld,
    dt: number
  ): void {
    if (Math.abs(this.camera.fov - this.baseFov) > 0.1) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }

    const fx = -Math.sin(targetYaw);
    const fz = -Math.cos(targetYaw);
    const anchor: Vec3 = {
      x: targetPos.x,
      y: targetPos.y + 1.85,
      z: targetPos.z,
    };

    const desiredOffset = { x: -fx * 4.8, y: 1.7, z: -fz * 4.8 };
    const dist = Math.hypot(desiredOffset.x, desiredOffset.y, desiredOffset.z);
    const rayDir = {
      x: desiredOffset.x / dist,
      y: desiredOffset.y / dist,
      z: desiredOffset.z / dist,
    };

    const wallHit = world.raycast(anchor, rayDir, dist, { filter: 'movement' });
    const safeDist = wallHit ? Math.max(1.2, wallHit.distance - 0.45) : dist;

    const goalPos = new THREE.Vector3(
      anchor.x + rayDir.x * safeDist,
      anchor.y + rayDir.y * safeDist,
      anchor.z + rayDir.z * safeDist
    );
    const goalLook = new THREE.Vector3(
      anchor.x + fx * 6.0,
      anchor.y - 0.15,
      anchor.z + fz * 6.0
    );

    if (!this.spectateInit) {
      this.spectatePos.copy(goalPos);
      this.spectateLook.copy(goalLook);
      this.spectateInit = true;
    } else {
      const blend = 1 - Math.exp(-8 * dt);
      this.spectatePos.lerp(goalPos, blend);
      this.spectateLook.lerp(goalLook, blend);
    }

    this.camera.position.copy(this.spectatePos);
    this.camera.lookAt(this.spectateLook);
  }

  /**
   * 主介面與自訂大廳的即時 3D 競技場空拍環繞鏡頭
   */
  public updateMenuOrbit(elapsedSec: number, arena: ArenaDefinition): void {
    this.spectateInit = false;
    if (Math.abs(this.camera.fov - 56) > 0.1) {
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
    }
    const isTdm = arena.mode === 'team_deathmatch';
    const isElim = arena.mode === 'elimination';
    const isPayload = arena.mode === 'payload_escort';
    const radius = isTdm ? 46 : isElim ? 64 : isPayload ? 74 : 86;
    const height = isTdm ? 28 : isElim ? 38 : isPayload ? 44 : 56;
    const angle = elapsedSec * 0.14;
    this.camera.position.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
    this.camera.lookAt(0, isTdm || isElim || isPayload ? 2 : 4, 0);
  }
}

import * as THREE from 'three';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { UnitCommand } from '../game/types/Command';
import { cloneVec3, Team, Vec3 } from '../game/types/Team';

/**
 * 階段 1 測試用英雄實體（封裝邏輯運動狀態 + Low-Poly 視覺模型）
 * 階段 2 將以此為基礎擴充為鷹眼／鐵壁／星語三大英雄。
 */
export class PlayerAvatar {
  public readonly team: Team;
  public readonly radius = 0.55;
  public readonly height = 1.95;

  public position: Vec3;
  public velocity: Vec3 = { x: 0, y: 0, z: 0 };
  public facingYaw = 0;
  public grounded = true;
  public onHighGround = false;

  public readonly mesh: THREE.Group;

  private readonly moveSpeed = 10.5;
  private readonly jumpSpeed = 10.2;
  private readonly gravity = 26.0;
  private readonly groundAccel = 65.0;
  private readonly airAccel = 22.0;

  private readonly leftLeg: THREE.Mesh;
  private readonly rightLeg: THREE.Mesh;
  private readonly leftArm: THREE.Mesh;
  private readonly rightArm: THREE.Mesh;
  private readonly bodyGroup: THREE.Group;
  private walkCycle = 0;

  constructor(team: Team, spawnPoint: Vec3) {
    this.team = team;
    this.position = cloneVec3(spawnPoint);

    // 建立清晰辨識的 Low-Poly 測試英雄外觀
    this.mesh = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.mesh.add(this.bodyGroup);

    const primaryColor = team === 'blue' ? 0x2563eb : 0xdc2626;
    const accentColor = team === 'blue' ? 0x38bdf8 : 0xf97316;
    const darkArmor = 0x1e293b;

    const armorMat = new THREE.MeshStandardMaterial({
      color: primaryColor,
      roughness: 0.45,
      metalness: 0.25,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: darkArmor,
      roughness: 0.6,
      metalness: 0.3,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.2,
      roughness: 0.2,
    });

    // 軀幹
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.72, 0.4), armorMat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    // 背包發光核心（從越肩背後觀看時清晰辨識陣營）
    const corePack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.14), glowMat);
    corePack.position.set(0, 1.15, 0.24);
    this.bodyGroup.add(corePack);

    // 雙肩甲
    const pauldronGeo = new THREE.BoxGeometry(0.28, 0.24, 0.44);
    const leftShoulder = new THREE.Mesh(pauldronGeo, darkMat);
    leftShoulder.position.set(-0.44, 1.38, 0);
    leftShoulder.castShadow = true;
    const rightShoulder = new THREE.Mesh(pauldronGeo, darkMat);
    rightShoulder.position.set(0.44, 1.38, 0);
    rightShoulder.castShadow = true;
    this.bodyGroup.add(leftShoulder, rightShoulder);

    // 頭部與前向發光護目鏡（明確區分正面朝向 -Z）
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), darkMat);
    head.position.y = 1.72;
    head.castShadow = true;
    this.bodyGroup.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.08), glowMat);
    visor.position.set(0, 1.74, -0.2);
    this.bodyGroup.add(visor);

    // 四肢（供移動與跳躍動畫）
    const legGeo = new THREE.BoxGeometry(0.22, 0.68, 0.24);
    legGeo.translate(0, -0.34, 0);
    this.leftLeg = new THREE.Mesh(legGeo, darkMat);
    this.leftLeg.position.set(-0.18, 0.72, 0);
    this.leftLeg.castShadow = true;
    this.rightLeg = new THREE.Mesh(legGeo, darkMat);
    this.rightLeg.position.set(0.18, 0.72, 0);
    this.rightLeg.castShadow = true;
    this.bodyGroup.add(this.leftLeg, this.rightLeg);

    const armGeo = new THREE.BoxGeometry(0.18, 0.6, 0.2);
    armGeo.translate(0, -0.28, 0);
    this.leftArm = new THREE.Mesh(armGeo, armorMat);
    this.leftArm.position.set(-0.46, 1.34, 0);
    this.leftArm.castShadow = true;
    this.rightArm = new THREE.Mesh(armGeo, armorMat);
    this.rightArm.position.set(0.46, 1.34, 0);
    this.rightArm.castShadow = true;
    this.bodyGroup.add(this.leftArm, this.rightArm);

    // 腳底定位光圈（增加跳躍與高台落點判斷手感）
    const ringGeo = new THREE.RingGeometry(0.42, 0.56, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: accentColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });
    const footRing = new THREE.Mesh(ringGeo, ringMat);
    footRing.rotation.x = -Math.PI / 2;
    footRing.position.y = 0.03;
    this.mesh.add(footRing);

    this.syncVisual(0);
  }

  /**
   * 固定步長物理與移動更新（完全經由 UnitCommand 驅動）
   */
  public updateLogic(cmd: UnitCommand, world: CollisionWorld, dt: number): void {
    // 1. 依 aimYaw 計算水平前／右方向向量
    const forwardX = -Math.sin(cmd.aimYaw);
    const forwardZ = -Math.cos(cmd.aimYaw);
    const rightX = Math.cos(cmd.aimYaw);
    const rightZ = -Math.sin(cmd.aimYaw);

    const desiredVx = (forwardX * cmd.moveForward + rightX * cmd.moveRight) * this.moveSpeed;
    const desiredVz = (forwardZ * cmd.moveForward + rightZ * cmd.moveRight) * this.moveSpeed;

    // 2. 平滑加速／煞車（地面俐落、空中保留適度控制力）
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

    // 3. 跳躍與重力
    if (cmd.jump && this.grounded) {
      this.velocity.y = this.jumpSpeed;
      this.grounded = false;
    }
    this.velocity.y -= this.gravity * dt;

    // 4. 透過 CollisionWorld 解析碰撞、斜坡攀爬與著地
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

    // 5. 角色面向平滑對齊越肩視角
    const angleDiff = Math.atan2(
      Math.sin(cmd.aimYaw - this.facingYaw),
      Math.cos(cmd.aimYaw - this.facingYaw)
    );
    this.facingYaw += angleDiff * Math.min(1, 14 * dt);
  }

  /**
   * 同步 3D 模型位置與簡易跑步／跳躍動畫
   */
  public syncVisual(dt: number): void {
    this.mesh.position.set(this.position.x, this.position.y, this.position.z);
    this.bodyGroup.rotation.y = this.facingYaw;

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && horizSpeed > 0.4) {
      this.walkCycle += dt * horizSpeed * 1.15;
      const swing = Math.sin(this.walkCycle) * 0.55;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.6;
      this.rightArm.rotation.x = swing * 0.6;
      this.bodyGroup.position.y = Math.abs(Math.cos(this.walkCycle)) * 0.06;
    } else if (!this.grounded) {
      this.leftLeg.rotation.x = 0.25;
      this.rightLeg.rotation.x = -0.35;
      this.leftArm.rotation.x = -0.35;
      this.rightArm.rotation.x = -0.35;
      this.bodyGroup.position.y = 0;
    } else {
      const decay = Math.max(0, 1 - 12 * dt);
      this.leftLeg.rotation.x *= decay;
      this.rightLeg.rotation.x *= decay;
      this.leftArm.rotation.x *= decay;
      this.rightArm.rotation.x *= decay;
      this.bodyGroup.position.y *= decay;
    }
  }
}

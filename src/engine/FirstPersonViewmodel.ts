import * as THREE from 'three';
import { HeroId } from '../game/types/HeroTypes';

export interface ViewmodelState {
  heroId: HeroId;
  moveSpeed: number;
  grounded: boolean;
  verticalVel: number;
  recoil: number;        // 0..1
  swingAnim: number;     // 0..1
  swingSide: number;     // -1 or +1
  reloading: boolean;
  sniperCharge: number;  // 0..1
  shieldActive: boolean;
  shieldRatio: number;   // 0..1
  shieldHitFlash: number;// 0..1
  stealthActive: boolean;
  overdriveActive: boolean;
  blazeRocketMode?: boolean;
  voltOrbActive?: boolean;
  yawDelta: number;
  pitchDelta: number;
}

/**
 * 獨立渲染層第一人稱武器／手臂／立體六角能量盾系統（永不穿牆、清晰構圖、紮實動態回饋）
 */
export class FirstPersonViewmodel {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly root = new THREE.Group();

  private currentHero: HeroId | null = null;
  private rightRig = new THREE.Group();
  private leftRig = new THREE.Group();

  // 武器細節動態節點
  private muzzleFlashMesh: THREE.Mesh | null = null;
  private sniperRailMat: THREE.MeshStandardMaterial | null = null;
  private fpShieldGroup: THREE.Group | null = null;
  private fpShieldMat: THREE.MeshBasicMaterial | null = null;
  private fpShieldFrameMat: THREE.MeshBasicMaterial | null = null;
  private staffOrbitGroup: THREE.Group | null = null;
  private healCrossGroup: THREE.Group | null = null;
  private blazeShotgunGroup: THREE.Group | null = null;
  private blazeRocketGroup: THREE.Group | null = null;

  private hexShieldTexture: THREE.CanvasTexture;
  private readonly muzzleLight: THREE.PointLight;
  private bobTime = 0;
  private swayX = 0;
  private swayY = 0;
  private shieldDeployT = 0;

  constructor(aspect: number) {
    // 專屬 60° Viewmodel 鏡頭，確保武器與能量盾在各種螢幕比例下都完整居中構圖
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.05, 10);

    // 專屬均勻棚拍打光 ＋ 開火瞬時槍口火光點光源，讓第一人稱手臂與武器金屬反光立體銳利！
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 1.45);
    const key = new THREE.DirectionalLight(0xfff7ed, 1.65);
    key.position.set(1.5, 2.5, 2.0);
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rim.position.set(-2.0, 1.0, -1.5);
    this.muzzleLight = new THREE.PointLight(0x7dd3fc, 0, 3.2);
    this.muzzleLight.position.set(0.28, -0.15, -0.78);
    this.scene.add(hemi, key, rim, this.muzzleLight, this.root);

    this.root.add(this.rightRig, this.leftRig);
    this.hexShieldTexture = this.createHexShieldTexture();
  }

  public setEnvironmentTexture(env: THREE.Texture | null): void {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.8;
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public update(dt: number, state: ViewmodelState): void {
    if (this.currentHero !== state.heroId) {
      this.rebuild(state.heroId);
      this.currentHero = state.heroId;
    }

    // 1. 滑鼠轉向武器慣性延遲（Weapon Sway）＋跳躍落地慣性
    const targetSwayX = Math.max(-0.045, Math.min(0.045, -state.yawDelta * 0.25));
    const targetSwayY = Math.max(-0.04, Math.min(0.04, -state.pitchDelta * 0.22));
    const swayLerp = 1 - Math.exp(-12 * dt);
    this.swayX += (targetSwayX - this.swayX) * swayLerp;
    this.swayY += (targetSwayY - this.swayY) * swayLerp;
    const airDip = state.grounded ? 0 : Math.max(-0.05, Math.min(0.05, -state.verticalVel * 0.004));

    // 2. 跑步呼吸與步伐擺動
    if (state.grounded && state.moveSpeed > 0.8) {
      this.bobTime += dt * Math.min(13.5, state.moveSpeed * 0.88);
    } else {
      this.bobTime += dt * 1.8;
    }
    const moving = state.grounded && state.moveSpeed > 0.8;
    const bobX = moving ? Math.cos(this.bobTime) * 0.018 : 0;
    const bobY = moving ? Math.abs(Math.sin(this.bobTime)) * 0.022 : Math.sin(this.bobTime) * 0.005;

    this.root.position.set(this.swayX, this.swayY + airDip, 0);

    // 開火瞬間動態槍口點光源打亮手持槍身與前臂！
    if (state.recoil > 0.25) {
      const flashColor =
        state.heroId === 'blaze'
          ? 0xf97316
          : state.heroId === 'volt'
            ? 0xfacc15
            : state.heroId === 'starwhisper'
              ? 0xd946ef
              : state.heroId === 'dawnlight' || state.heroId === 'pulse'
                ? 0x4ade80
                : 0x38bdf8;
      this.muzzleLight.color.setHex(flashColor);
      this.muzzleLight.intensity = state.recoil * 5.2;
    } else {
      this.muzzleLight.intensity = 0;
    }

    // 3. 依職業更新第一人稱武器／護盾動作回饋
    if (state.heroId === 'hawkeye') {
      const ads = state.sniperCharge;
      const reloadDrop = state.reloading ? -0.18 : 0;
      const kickZ = state.recoil * 0.14;
      const kickPitch = state.recoil * 0.18;

      this.rightRig.position.set(
        0.26 * (1 - ads * 0.62) + bobX * (1 - ads * 0.7),
        -0.24 + ads * 0.045 + reloadDrop - bobY * (1 - ads * 0.7),
        -0.56 + kickZ - ads * 0.06
      );
      this.rightRig.rotation.set(
        kickPitch - (state.reloading ? 0.62 : 0),
        0,
        state.reloading ? 0.55 : 0
      );

      if (this.muzzleFlashMesh) {
        this.muzzleFlashMesh.visible = state.recoil > 0.45;
        if (this.muzzleFlashMesh.visible) {
          this.muzzleFlashMesh.rotation.z += dt * 35;
          const s = 0.75 + state.recoil * 0.7;
          this.muzzleFlashMesh.scale.set(s, s, s);
        }
      }
      if (this.sniperRailMat) {
        const isHot = ads > 0.1 || state.overdriveActive;
        this.sniperRailMat.color.setHex(isHot ? 0xfacc15 : 0x38bdf8);
        this.sniperRailMat.emissive.setHex(isHot ? 0xf59e0b : 0x0ea5e9);
        this.sniperRailMat.emissiveIntensity = 1.4 + ads * 1.8;
      }
    } else if (state.heroId === 'ironwall') {
      // 平滑展開／收起能量盾動畫（0 -> 1）
      const targetDeploy = state.shieldActive ? 1 : 0;
      this.shieldDeployT += (targetDeploy - this.shieldDeployT) * (1 - Math.exp(-16 * dt));

      // 右手巨型能量重鎚：揮砍時橫掃整個螢幕，舉盾時下收讓出視野
      const swing = Math.sin(state.swingAnim * Math.PI);
      const shieldLowerY = this.shieldDeployT * -0.45;
      this.rightRig.position.set(
        0.34 - swing * 0.82 + bobX,
        -0.28 + shieldLowerY + swing * 0.14 - bobY,
        -0.64 - swing * 0.14
      );
      this.rightRig.rotation.set(
        -0.1 - swing * 0.45,
        swing * 1.55,
        0.22 + swing * 1.15
      );

      // 左手護盾產生器臂甲
      this.leftRig.position.set(
        -0.34 + this.shieldDeployT * 0.12 - bobX * 0.5,
        -0.46 + this.shieldDeployT * 0.24 - bobY * 0.5,
        -0.58 + state.shieldHitFlash * 0.05
      );
      this.leftRig.rotation.set(0, 0.25 - this.shieldDeployT * 0.25, 0);

      // 第一人稱立體六角能量盾面板（居中完整呈現四邊發光框＋六角能量網格＋擋彈閃光震動！）
      if (this.fpShieldGroup && this.fpShieldMat && this.fpShieldFrameMat) {
        const visible = this.shieldDeployT > 0.03;
        this.fpShieldGroup.visible = visible;
        if (visible) {
          const hitKick = state.shieldHitFlash * 0.06;
          const shakeX = state.shieldHitFlash > 0 ? (Math.random() - 0.5) * 0.025 : 0;
          this.fpShieldGroup.position.set(shakeX, -0.02, -1.12 + hitKick);
          this.fpShieldGroup.scale.set(
            0.2 + 0.8 * this.shieldDeployT,
            0.35 + 0.65 * this.shieldDeployT,
            1
          );

          const low = state.shieldRatio < 0.25;
          const flash = state.shieldHitFlash > 0.05;
          this.fpShieldMat.color.setHex(
            flash ? 0xe0f2fe : low ? 0xf87171 : 0x38bdf8
          );
          this.fpShieldMat.opacity = flash
            ? 0.62
            : 0.32 + 0.18 * state.shieldRatio;
          this.fpShieldFrameMat.color.setHex(
            flash ? 0xffffff : low ? 0xff4d4f : 0x7dd3fc
          );
        }
      }
    } else if (state.heroId === 'starwhisper') {
      const castPush = state.recoil * 0.16;
      this.rightRig.position.set(0.32 + bobX, -0.28 - bobY, -0.58 - castPush);
      this.rightRig.rotation.set(-castPush * 1.6, 0, 0);

      this.leftRig.position.set(-0.32 - bobX, -0.26 - bobY, -0.56 - castPush * 1.1);
      this.leftRig.rotation.set(-castPush * 1.2, 0.15, 0);

      if (this.staffOrbitGroup) {
        this.staffOrbitGroup.rotation.y += dt * (2.6 + state.recoil * 8);
        this.staffOrbitGroup.rotation.x += dt * 1.5;
      }
    } else if (state.heroId === 'shadowblade') {
      const slash = Math.sin(state.swingAnim * Math.PI);
      const rSlash = state.swingSide >= 0 ? slash : 0;
      const lSlash = state.swingSide < 0 ? slash : 0;

      this.rightRig.position.set(
        0.29 - rSlash * 0.52 + bobX,
        -0.25 + rSlash * 0.14 - bobY,
        -0.5 - rSlash * 0.24
      );
      this.rightRig.rotation.set(
        -0.18 - rSlash * 1.05,
        rSlash * 0.95,
        0.18 + rSlash * 0.9
      );

      this.leftRig.position.set(
        -0.29 + lSlash * 0.52 - bobX,
        -0.25 + lSlash * 0.14 - bobY,
        -0.5 - lSlash * 0.24
      );
      this.leftRig.rotation.set(
        -0.18 - lSlash * 1.05,
        -lSlash * 0.95,
        -0.18 - lSlash * 0.9
      );

      this.root.traverse((child) => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
          child.material.transparent = state.stealthActive;
          child.material.opacity = state.stealthActive ? 0.36 : 1;
        }
      });
    } else if (state.heroId === 'dawnlight') {
      const pulse = state.recoil * 0.14;
      this.rightRig.position.set(0.32 + bobX, -0.28 - bobY, -0.58 - pulse);
      this.rightRig.rotation.set(-pulse * 1.4, 0, 0);

      this.leftRig.position.set(-0.31 - bobX, -0.25 - bobY, -0.56 - pulse * 0.9);
      if (this.healCrossGroup) {
        this.healCrossGroup.rotation.y += dt * (2.4 + state.recoil * 8);
      }
    } else if (state.heroId === 'blaze') {
      // 赤焰：平時雙管電漿霰彈槍；按 E 切換為肩扛重型火箭筒！
      const inRocket = Boolean(state.blazeRocketMode);
      if (this.blazeShotgunGroup) this.blazeShotgunGroup.visible = !inRocket;
      if (this.blazeRocketGroup) this.blazeRocketGroup.visible = inRocket;
      const reloadDrop = !inRocket && state.reloading ? -0.2 : 0;
      const kickZ = state.recoil * 0.22;
      const kickPitch = state.recoil * 0.28;
      this.rightRig.position.set(
        inRocket ? 0.3 : 0.28 + bobX,
        (inRocket ? -0.22 : -0.26) + reloadDrop - bobY,
        -0.54 + kickZ
      );
      this.rightRig.rotation.set(kickPitch - (!inRocket && state.reloading ? 0.65 : 0), 0, !inRocket && state.reloading ? 0.5 : 0);
      if (this.muzzleFlashMesh) {
        this.muzzleFlashMesh.visible = !inRocket && state.recoil > 0.35;
        if (this.muzzleFlashMesh.visible) {
          this.muzzleFlashMesh.rotation.z += dt * 40;
          const s = 1.0 + state.recoil * 0.95;
          this.muzzleFlashMesh.scale.set(s, s, s);
        }
      }
    } else if (state.heroId === 'titan') {
      // 泰坦：左右重裝機甲巨拳交替揮擊重拳！
      const punch = Math.sin(state.swingAnim * Math.PI);
      const rPunch = state.swingSide >= 0 ? punch : 0;
      const lPunch = state.swingSide < 0 ? punch : 0;
      this.rightRig.position.set(
        0.34 - rPunch * 0.26 + bobX * 0.8,
        -0.28 + rPunch * 0.14 - bobY * 0.8,
        -0.52 - rPunch * 0.38
      );
      this.rightRig.rotation.set(-rPunch * 0.35, rPunch * 0.35, rPunch * 0.25);
      this.leftRig.position.set(
        -0.34 + lPunch * 0.26 - bobX * 0.8,
        -0.28 + lPunch * 0.14 - bobY * 0.8,
        -0.52 - lPunch * 0.38
      );
      this.leftRig.rotation.set(-lPunch * 0.35, -lPunch * 0.35, -lPunch * 0.25);
    } else if (state.heroId === 'volt') {
      // 雷鳴：平時雙手電弧導體；E 暗黑雷球形態隱藏雙手只留高能黑電光環！
      const inOrb = Boolean(state.voltOrbActive);
      this.rightRig.visible = !inOrb;
      this.leftRig.visible = !inOrb;
      const zap = state.recoil * 0.18;
      this.rightRig.position.set(0.3 + bobX, -0.25 - bobY, -0.54 - zap);
      this.rightRig.rotation.set(-zap * 1.4, -0.1, 0);
      this.leftRig.position.set(-0.3 - bobX, -0.25 - bobY, -0.54 - zap);
      this.leftRig.rotation.set(-zap * 1.4, 0.1, 0);
      if (this.staffOrbitGroup) {
        this.staffOrbitGroup.rotation.y += dt * (6.5 + state.recoil * 16);
        this.staffOrbitGroup.rotation.z += dt * 4.0;
      }
    } else if (state.heroId === 'frostfang') {
      // 霜牙：雙手反握寒冰短匕首高速交叉快斬！
      const slash = Math.sin(state.swingAnim * Math.PI);
      const rSlash = state.swingSide >= 0 ? slash : 0;
      const lSlash = state.swingSide < 0 ? slash : 0;
      const throwKick = state.recoil * 0.22;
      this.rightRig.position.set(
        0.29 - rSlash * 0.48 + bobX,
        -0.24 + rSlash * 0.12 - bobY,
        -0.5 - rSlash * 0.26 - throwKick
      );
      this.rightRig.rotation.set(-0.14 - rSlash * 0.95 - throwKick, rSlash * 0.9, 0.2 + rSlash * 0.85);
      this.leftRig.position.set(
        -0.29 + lSlash * 0.48 - bobX,
        -0.24 + lSlash * 0.12 - bobY,
        -0.5 - lSlash * 0.26
      );
      this.leftRig.rotation.set(-0.14 - lSlash * 0.95, -lSlash * 0.9, -0.2 - lSlash * 0.85);
    } else if (state.heroId === 'pulse') {
      // 律動：霓虹音波共鳴砲脈動伸縮
      const kick = state.recoil * 0.14;
      this.rightRig.position.set(0.3 + bobX, -0.26 - bobY, -0.56 + kick);
      this.rightRig.rotation.set(kick * 0.9, 0, 0);
      this.leftRig.position.set(-0.32 - bobX * 0.6, -0.32 - bobY * 0.6, -0.56 - kick * 0.5);
      if (this.staffOrbitGroup) {
        this.staffOrbitGroup.rotation.z += dt * (3.2 + state.recoil * 12);
        const s = 1 + state.recoil * 0.28;
        this.staffOrbitGroup.scale.set(s, s, s);
      }
    }
  }

  private createArmMesh(sleeveHex: number, gloveHex: number, scale = 1): THREE.Group {
    const g = new THREE.Group();
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: sleeveHex,
      roughness: 0.48,
      metalness: 0.32,
    });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: gloveHex,
      roughness: 0.55,
      metalness: 0.25,
    });
    const forearm = new THREE.Mesh(
      new THREE.BoxGeometry(0.11 * scale, 0.11 * scale, 0.36 * scale),
      sleeveMat
    );
    forearm.position.set(0, -0.08, 0.18);
    const hand = new THREE.Mesh(
      new THREE.BoxGeometry(0.1 * scale, 0.095 * scale, 0.12 * scale),
      gloveMat
    );
    hand.position.set(0, -0.05, -0.02);
    g.add(forearm, hand);
    return g;
  }

  private createHexShieldTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 320;
    const ctx = canvas.getContext('2d')!;

    // 半透明科技藍底光暈
    const grad = ctx.createRadialGradient(256, 160, 20, 256, 160, 270);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
    grad.addColorStop(0.7, 'rgba(14, 165, 233, 0.38)');
    grad.addColorStop(1, 'rgba(125, 211, 252, 0.72)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 清晰可見的六角蜂巢能量網格（讓玩家一眼看得出這是一面實體科技護盾！）
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.75)';
    ctx.lineWidth = 2;
    const r = 24;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    for (let col = -1; col < canvas.width / dx + 2; col++) {
      for (let row = -1; row < canvas.height / dy + 2; row++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 3) * k;
          const px = cx + r * Math.cos(a);
          const py = cy + r * Math.sin(a);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }

    // 中央護盾能量紋章
    ctx.strokeStyle = 'rgba(240, 249, 255, 0.95)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(256, 118);
    ctx.lineTo(292, 160);
    ctx.lineTo(256, 202);
    ctx.lineTo(220, 160);
    ctx.closePath();
    ctx.stroke();

    // 四角能量括號
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#e0f2fe';
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    return tex;
  }

  private rebuild(heroId: HeroId): void {
    this.rightRig.clear();
    this.leftRig.clear();
    this.rightRig.visible = true;
    this.leftRig.visible = true;
    this.muzzleFlashMesh = null;
    this.sniperRailMat = null;
    this.staffOrbitGroup = null;
    this.healCrossGroup = null;
    this.blazeShotgunGroup = null;
    this.blazeRocketGroup = null;
    this.shieldDeployT = 0;

    if (this.fpShieldGroup) {
      this.root.remove(this.fpShieldGroup);
      this.fpShieldGroup = null;
      this.fpShieldMat = null;
      this.fpShieldFrameMat = null;
    }

    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.45,
      metalness: 0.5,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.35,
      metalness: 0.6,
    });

    if (heroId === 'hawkeye') {
      // 鷹眼：6 發科幻重型左輪手槍（立體轉輪彈巢＋六角槍管＋雷射準星！）
      const railMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.6,
      });
      this.sniperRailMat = railMat;

      this.rightRig.add(this.createArmMesh(0x0284c7, 0x0f172a, 1.0));

      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.16, 0.085), darkMat);
      grip.position.set(0, -0.05, -0.04);
      grip.rotation.x = 0.25;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.11, 0.28), steelMat);
      frame.position.set(0, 0.04, -0.16);
      // 招牌六發轉輪彈巢
      const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.13, 6), darkMat);
      cylinder.rotation.x = Math.PI / 2;
      cylinder.position.set(0, 0.045, -0.17);
      const cylinderRing = new THREE.Mesh(new THREE.TorusGeometry(0.059, 0.008, 6, 12), railMat);
      cylinderRing.position.set(0, 0.045, -0.17);
      // 重型左輪長槍管
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.082, 0.34), darkMat);
      barrel.position.set(0, 0.065, -0.44);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.022, 0.36), railMat);
      topRail.position.set(0, 0.115, -0.42);
      const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.05, 0.04), railMat);
      hammer.position.set(0, 0.11, -0.04);
      this.rightRig.add(grip, frame, cylinder, cylinderRing, barrel, topRail, hammer);

      const flash = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.1, 0),
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.95 })
      );
      flash.position.set(0, 0.065, -0.65);
      flash.visible = false;
      this.muzzleFlashMesh = flash;
      this.rightRig.add(flash);
    } else if (heroId === 'ironwall') {
      const blueArmor = new THREE.MeshStandardMaterial({
        color: 0x1d4ed8,
        roughness: 0.35,
        metalness: 0.5,
      });
      const blueGlow = new THREE.MeshStandardMaterial({
        color: 0x60a5fa,
        emissive: 0x3b82f6,
        emissiveIntensity: 1.6,
      });

      // 右手重裝臂甲＋巨型火箭能量重鎚
      this.rightRig.add(this.createArmMesh(0x1d4ed8, 0x0f172a, 1.25));
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.88, 8), darkMat);
      handle.position.set(0, 0.24, -0.06);
      handle.rotation.x = 0.22;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.34), blueArmor);
      head.position.set(0, 0.55, -0.14);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.18), blueGlow);
      edge.position.set(0, 0.55, -0.24);
      this.rightRig.add(handle, head, edge);

      // 左手重裝護盾臂甲＋發光投影器
      this.leftRig.add(this.createArmMesh(0x1d4ed8, 0x0f172a, 1.25));
      const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.06, 8), blueGlow);
      emitter.rotation.x = Math.PI / 2;
      emitter.position.set(0.06, 0.02, -0.1);
      this.leftRig.add(emitter);

      // 第一人稱清晰六角能量盾牆（完整落在 60° Viewmodel 畫面中，四周邊框＋蜂巢網格清晰可見！）
      const shieldGroup = new THREE.Group();
      shieldGroup.position.set(0, -0.02, -1.12);

      const shieldMat = new THREE.MeshBasicMaterial({
        map: this.hexShieldTexture,
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.fpShieldMat = shieldMat;

      const panelW = 1.22;
      const panelH = 0.74;
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), shieldMat);
      shieldGroup.add(glass);

      const frameMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
      this.fpShieldFrameMat = frameMat;
      const barT = 0.026;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(panelW + barT, barT, 0.02), frameMat);
      topBar.position.y = panelH / 2;
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(panelW + barT, barT, 0.02), frameMat);
      botBar.position.y = -panelH / 2;
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(barT, panelH, 0.02), frameMat);
      leftBar.position.x = -panelW / 2;
      const rightBar = new THREE.Mesh(new THREE.BoxGeometry(barT, panelH, 0.02), frameMat);
      rightBar.position.x = panelW / 2;
      shieldGroup.add(topBar, botBar, leftBar, rightBar);

      shieldGroup.visible = false;
      this.fpShieldGroup = shieldGroup;
      this.root.add(shieldGroup);
    } else if (heroId === 'starwhisper') {
      const purpleGlow = new THREE.MeshStandardMaterial({
        color: 0xd8b4fe,
        emissive: 0xa855f7,
        emissiveIntensity: 1.65,
      });

      this.rightRig.add(this.createArmMesh(0x7e22ce, 0x1e1b4b, 0.92));
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.85, 6), darkMat);
      staff.position.set(0, 0.22, -0.1);
      staff.rotation.x = 0.3;
      const orbitGroup = new THREE.Group();
      orbitGroup.position.set(0, 0.56, -0.22);
      orbitGroup.add(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), purpleGlow),
        new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.012, 6, 18), purpleGlow)
      );
      this.staffOrbitGroup = orbitGroup;
      this.rightRig.add(staff, orbitGroup);

      this.leftRig.add(this.createArmMesh(0x7e22ce, 0x1e1b4b, 0.92));
      const leftOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 1), purpleGlow);
      leftOrb.position.set(0.02, 0.08, -0.12);
      this.leftRig.add(leftOrb);
    } else if (heroId === 'shadowblade') {
      const crimsonGlow = new THREE.MeshStandardMaterial({
        color: 0xfb7185,
        emissive: 0xe11d48,
        emissiveIntensity: 1.75,
      });

      const attachBlade = (target: THREE.Group, mirror: number) => {
        target.add(this.createArmMesh(0x9f1239, 0x0f172a, 0.95));
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.04), steelMat);
        guard.position.set(0, 0.0, -0.1);
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.48, 4), crimsonGlow);
        blade.rotation.x = -Math.PI / 2;
        blade.scale.set(0.35, 1, 1);
        blade.position.set(0.02 * mirror, 0.02, -0.34);
        target.add(guard, blade);
      };
      attachBlade(this.rightRig, -1);
      attachBlade(this.leftRig, 1);
    } else if (heroId === 'dawnlight') {
      const goldGlow = new THREE.MeshStandardMaterial({
        color: 0xfde047,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.55,
      });
      const whiteArmor = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        roughness: 0.3,
        metalness: 0.2,
      });

      this.rightRig.add(this.createArmMesh(0xd97706, 0xf8fafc, 0.94));
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.78, 8), whiteArmor);
      staff.position.set(0, 0.2, -0.1);
      staff.rotation.x = 0.32;
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 20), goldGlow);
      halo.position.set(0, 0.5, -0.2);
      const sunCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), goldGlow);
      sunCore.position.set(0, 0.5, -0.2);
      this.rightRig.add(staff, halo, sunCore);

      this.leftRig.add(this.createArmMesh(0xd97706, 0xf8fafc, 0.94));
      const crossGroup = new THREE.Group();
      crossGroup.position.set(0.02, 0.1, -0.14);
      crossGroup.add(
        new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.16, 0.038), goldGlow),
        new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.038, 0.038), goldGlow)
      );
      this.healCrossGroup = crossGroup;
      this.leftRig.add(crossGroup);
    } else if (heroId === 'blaze') {
      // 赤焰：雙管電漿霰彈槍 ＋ 按 E 切換的重型肩扛火箭筒！
      const flameGlow = new THREE.MeshStandardMaterial({
        color: 0xfb923c,
        emissive: 0xea580c,
        emissiveIntensity: 1.7,
      });
      this.rightRig.add(this.createArmMesh(0xc2410c, 0x0f172a, 1.05));

      const shotgunGroup = new THREE.Group();
      const support = this.createArmMesh(0xc2410c, 0x0f172a, 0.95);
      support.position.set(-0.2, -0.06, -0.22);
      support.rotation.y = -0.42;
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.52), darkMat);
      receiver.position.set(0, 0.02, -0.18);
      const barrelGeo = new THREE.CylinderGeometry(0.035, 0.038, 0.46, 8);
      const bL = new THREE.Mesh(barrelGeo, steelMat);
      bL.rotation.x = Math.PI / 2;
      bL.position.set(-0.042, 0.055, -0.52);
      const bR = new THREE.Mesh(barrelGeo, steelMat);
      bR.rotation.x = Math.PI / 2;
      bR.position.set(0.042, 0.055, -0.52);
      const heatStrip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.032, 0.36), flameGlow);
      heatStrip.position.set(0, 0.11, -0.34);
      shotgunGroup.add(support, receiver, bL, bR, heatStrip);
      this.blazeShotgunGroup = shotgunGroup;
      this.rightRig.add(shotgunGroup);

      // E 重型單發火箭筒模型（切出時霸氣十足！）
      const rocketGroup = new THREE.Group();
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.92, 12), darkMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, 0.08, -0.24);
      const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.022, 8, 16), flameGlow);
      muzzleRing.position.set(0, 0.08, -0.7);
      const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.2, 8), flameGlow);
      warhead.rotation.x = -Math.PI / 2;
      warhead.position.set(0, 0.08, -0.74);
      rocketGroup.add(tube, muzzleRing, warhead);
      rocketGroup.visible = false;
      this.blazeRocketGroup = rocketGroup;
      this.rightRig.add(rocketGroup);

      const flash = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.11, 0),
        new THREE.MeshBasicMaterial({ color: 0xfdba74, transparent: true, opacity: 0.95 })
      );
      flash.position.set(0, 0.05, -0.78);
      flash.visible = false;
      this.muzzleFlashMesh = flash;
      this.rightRig.add(flash);
    } else if (heroId === 'titan') {
      // 泰坦：左右重裝機甲巨拳（大地近戰重擊！）
      const rockArmor = new THREE.MeshStandardMaterial({
        color: 0x0f766e,
        roughness: 0.55,
        metalness: 0.35,
      });
      const tealGlow = new THREE.MeshStandardMaterial({
        color: 0x2dd4bf,
        emissive: 0x0d9488,
        emissiveIntensity: 1.5,
      });
      const buildMechaFist = (target: THREE.Group) => {
        target.add(this.createArmMesh(0x115e59, 0x0f172a, 1.35));
        const gauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.24), rockArmor);
        gauntlet.position.set(0, -0.02, -0.14);
        const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.07), tealGlow);
        knuckle.position.set(0, 0.02, -0.26);
        target.add(gauntlet, knuckle);
      };
      buildMechaFist(this.rightRig);
      buildMechaFist(this.leftRig);
    } else if (heroId === 'volt') {
      // 雷鳴：雙手高壓電弧護腕＋右掌高速自轉雷電核心
      const voltGlow = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xeab308,
        emissiveIntensity: 1.85,
      });
      this.rightRig.add(this.createArmMesh(0x1e3a8a, 0x0f172a, 0.94));
      this.leftRig.add(this.createArmMesh(0x1e3a8a, 0x0f172a, 0.94));

      const arcCore = new THREE.Group();
      arcCore.position.set(-0.02, 0.1, -0.18);
      arcCore.add(
        new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), voltGlow),
        new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.014, 6, 16), voltGlow)
      );
      this.staffOrbitGroup = arcCore;
      this.rightRig.add(arcCore);

      const leftSpire = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 4), voltGlow);
      leftSpire.rotation.x = -Math.PI / 2;
      leftSpire.position.set(0.02, 0.06, -0.18);
      this.leftRig.add(leftSpire);
    } else if (heroId === 'frostfang') {
      // 霜牙：雙手「反握」寒冰短匕首（刀尖朝外側下方，俐落反手刺殺姿勢！）
      const iceGlow = new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.85,
      });
      const buildReverseDagger = (target: THREE.Group, side: number) => {
        target.add(this.createArmMesh(0x164e63, 0x0f172a, 0.92));
        const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.14, 6), darkMat);
        hilt.position.set(0, -0.02, -0.08);
        const guard = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.024, 0.03), steelMat);
        guard.position.set(0, -0.08, -0.08);
        // 反握刀刃向下斜後延伸
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.34, 4), iceGlow);
        blade.rotation.x = Math.PI * 0.72;
        blade.rotation.z = side * 0.22;
        blade.scale.set(0.35, 1, 1);
        blade.position.set(side * 0.04, -0.2, -0.14);
        target.add(hilt, guard, blade);
      };
      buildReverseDagger(this.rightRig, 1);
      buildReverseDagger(this.leftRig, -1);
    } else if (heroId === 'pulse') {
      // 律動：霓虹音波共鳴砲＋前端脈動音波環
      const neonGlow = new THREE.MeshStandardMaterial({
        color: 0x86efac,
        emissive: 0x22c55e,
        emissiveIntensity: 1.65,
      });
      this.rightRig.add(this.createArmMesh(0x14532d, 0x0f172a, 0.98));
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.06, 0.56, 12), darkMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.03, -0.28);
      const ringGroup = new THREE.Group();
      ringGroup.position.set(0, 0.03, -0.58);
      ringGroup.add(
        new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 18), neonGlow),
        new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.012, 8, 14), neonGlow)
      );
      this.staffOrbitGroup = ringGroup;
      this.rightRig.add(barrel, ringGroup);

      this.leftRig.add(this.createArmMesh(0x14532d, 0x0f172a, 0.92));
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.14), neonGlow);
      pad.position.set(0.02, 0.04, -0.14);
      this.leftRig.add(pad);
    }
  }
}

import * as THREE from 'three';
import { ArenaDefinition, BoxCollider, RampCollider } from '../game/map/ArenaData';
import { Vec3 } from '../game/types/Team';
import {
  createArchitecturalWallTextures,
  createCargoCrateTextures,
  createDeckingTextures,
  createFloorBumpTexture,
  createWorldTiledBoxGeometry,
} from './ProceduralTextures';

interface AnimatedCrystal {
  mesh: THREE.Object3D;
  baseY: number;
  speed: number;
  phase: number;
}

/**
 * 雙模式場地 3D 渲染建構器
 * - push_3lane：220×220 經典三路峽谷（石板三路、河道、野區高牆）
 * - team_deathmatch：96×76 CS:GO／特戰英豪風格戰術競技場（A/MID/B 區標示、戰術箱掩體、定時治療包）
 */
export class ArenaRenderer {
  public readonly group = new THREE.Group();
  private readonly animatedCrystals: AnimatedCrystal[] = [];
  private readonly healthPackMeshes = new Map<string, THREE.Object3D>();
  private readonly ownedTextures: THREE.Texture[] = [];
  private ambientMotes: THREE.Points | null = null;
  private readonly isTDM: boolean;
  private readonly isElimination: boolean;
  private readonly isPayload: boolean;

  constructor(arena: ArenaDefinition) {
    this.isElimination = arena.mode === 'elimination';
    this.isPayload = arena.mode === 'payload_escort';
    this.isTDM = arena.mode === 'team_deathmatch' || this.isElimination || this.isPayload;
    this.buildFloor(arena);
    this.buildBoxes(arena.boxes);
    this.buildRamps(arena.ramps);
    this.buildPayloadTrack(arena);
    this.buildJumpPads(arena);
    this.buildHealthPacks(arena);
    this.buildFountains(arena);
    this.buildAmbientMotes(arena);
  }

  public setHealthPackAvailable(id: string, available: boolean): void {
    const obj = this.healthPackMeshes.get(id);
    if (obj) obj.visible = available;
  }

  public update(elapsedSec: number): void {
    for (const item of this.animatedCrystals) {
      item.mesh.rotation.y = elapsedSec * item.speed + item.phase;
      item.mesh.position.y = item.baseY + Math.sin(elapsedSec * 2.4 + item.phase) * 0.18;
    }
    if (this.ambientMotes) {
      this.ambientMotes.rotation.y = elapsedSec * 0.015;
      this.ambientMotes.position.y = Math.sin(elapsedSec * 0.55) * 0.65;
    }
  }

  public dispose(): void {
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;
  }

  private buildFloor(arena: ArenaDefinition): void {
    const floorTex = this.isTDM
      ? this.createTDMFloorTexture(arena.width, arena.length)
      : this.createThreeLaneFloorTexture(arena.width);
    floorTex.colorSpace = THREE.SRGBColorSpace;
    const floorBump = createFloorBumpTexture();
    this.ownedTextures.push(floorTex, floorBump);

    const floorGeo = new THREE.PlaneGeometry(arena.width, arena.length);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      bumpMap: floorBump,
      bumpScale: 0.08,
      roughness: this.isTDM ? 0.68 : 0.78,
      metalness: this.isTDM ? 0.18 : 0.12,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
  }

  /**
   * CS:GO / 特戰英豪風格戰術場地地面貼圖（混凝土格紋＋A/MID/B 區噴漆標示＋藍紅基地色帶）
   */
  private createTDMFloorTexture(worldW: number, worldL: number): THREE.CanvasTexture {
    const cw = 1024;
    const ch = 800;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;

    const toX = (x: number) => ((x + worldW / 2) / worldW) * cw;
    const toY = (z: number) => ((z + worldL / 2) / worldL) * ch;

    // 戰術混凝土深灰藍底
    ctx.fillStyle = '#242c3a';
    ctx.fillRect(0, 0, cw, ch);

    // 紅方北區 (上) 與 藍方南區 (下) 出生色暈
    const redG = ctx.createLinearGradient(0, 0, 0, toY(-18));
    redG.addColorStop(0, 'rgba(220, 38, 38, 0.34)');
    redG.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = redG;
    ctx.fillRect(0, 0, cw, toY(-18));

    const blueG = ctx.createLinearGradient(0, ch, 0, toY(18));
    blueG.addColorStop(0, 'rgba(37, 99, 235, 0.34)');
    blueG.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = blueG;
    ctx.fillRect(0, toY(18), cw, ch - toY(18));

    // A / MID / B 區亮底面板
    ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.fillRect(toX(-45), toY(-22), toX(-22) - toX(-45), toY(22) - toY(-22));
    ctx.fillRect(toX(-16), toY(-18), toX(16) - toX(-16), toY(18) - toY(-18));
    ctx.fillRect(toX(22), toY(-22), toX(45) - toX(22), toY(22) - toY(-22));

    // 戰術地磚網格
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= cw; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ch);
      ctx.stroke();
    }
    for (let y = 0; y <= ch; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cw, y);
      ctx.stroke();
    }

    // 中線黃色警戒線
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 14]);
    ctx.beginPath();
    ctx.moveTo(0, ch / 2);
    ctx.lineTo(cw, ch / 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 地面噴漆大字（團隊戰鬥：A / MID / B；殲滅模式：WEST HIGH / MID / EAST；推進模式：START / OVERPASS / GOAL）
    ctx.font =
      this.isElimination || this.isPayload
        ? '900 40px "Segoe UI", sans-serif'
        : '900 72px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
    if (this.isPayload) {
      ctx.fillText('START PLAZA', toX(-42), toY(42));
      ctx.fillText('OVERPASS 2F', toX(4), toY(-4));
      ctx.fillText('CANYON TURN', toX(36), toY(26));
      ctx.fillText('GOAL', toX(50), toY(-38));
    } else if (this.isElimination) {
      ctx.fillText('WEST HIGH', toX(-50), toY(0));
      ctx.fillText('MID RUINS', toX(0), toY(0));
      ctx.fillText('EAST CARGO', toX(50), toY(0));
    } else {
      ctx.fillText('A', toX(-34), toY(0));
      ctx.fillText('MID', toX(0), toY(0));
      ctx.fillText('B', toX(34), toY(0));
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 8;
    return tex;
  }

  private createThreeLaneFloorTexture(worldSize: number): THREE.CanvasTexture {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const toPx = (coord: number) => ((coord + worldSize / 2) / worldSize) * size;
    const scaleLen = (len: number) => (len / worldSize) * size;

    ctx.fillStyle = '#182b29';
    ctx.fillRect(0, 0, size, size);

    const blueGrad = ctx.createRadialGradient(toPx(-82), toPx(82), 20, toPx(-82), toPx(82), scaleLen(62));
    blueGrad.addColorStop(0, 'rgba(37, 99, 235, 0.42)');
    blueGrad.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = blueGrad;
    ctx.fillRect(0, 0, size, size);

    const redGrad = ctx.createRadialGradient(toPx(82), toPx(-82), 20, toPx(82), toPx(-82), scaleLen(62));
    redGrad.addColorStop(0, 'rgba(220, 38, 38, 0.42)');
    redGrad.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = redGrad;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.strokeStyle = '#0f4c6b';
    ctx.lineWidth = scaleLen(16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(toPx(-96), toPx(-96));
    ctx.lineTo(toPx(96), toPx(96));
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = scaleLen(6);
    ctx.beginPath();
    ctx.moveTo(toPx(-96), toPx(-96));
    ctx.lineTo(toPx(96), toPx(96));
    ctx.stroke();
    ctx.restore();

    const drawLane = (pts: Array<[number, number]>, width: number) => {
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = scaleLen(width + 2.4);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      pts.forEach(([x, z], i) => {
        if (i === 0) ctx.moveTo(toPx(x), toPx(z));
        else ctx.lineTo(toPx(x), toPx(z));
      });
      ctx.stroke();

      ctx.strokeStyle = '#2d3a4b';
      ctx.lineWidth = scaleLen(width);
      ctx.stroke();

      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 14]);
      ctx.stroke();
      ctx.restore();
    };

    drawLane([[-88, 76], [-88, -88], [76, -88]], 17);
    drawLane([[-76, 88], [88, 88], [88, -76]], 17);
    drawLane([[-78, 78], [78, -78]], 18);

    ctx.fillStyle = '#263449';
    ctx.beginPath();
    ctx.arc(toPx(-82), toPx(82), scaleLen(30), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#332533';
    ctx.beginPath();
    ctx.arc(toPx(82), toPx(-82), scaleLen(30), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(toPx(0), toPx(0), scaleLen(11), 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const gridStep = size / 44;
    for (let i = 0; i <= 44; i++) {
      const p = i * gridStep;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 8;
    return tex;
  }

  private buildBoxes(boxes: BoxCollider[]): void {
    const boundaryTex = createArchitecturalWallTextures('boundary');
    const wallTex = createArchitecturalWallTextures(this.isTDM ? 'tdm' : 'jungle');
    const crateTex = createCargoCrateTextures();
    const deckTex = createDeckingTextures();
    this.ownedTextures.push(
      boundaryTex.map,
      boundaryTex.bumpMap,
      wallTex.map,
      wallTex.bumpMap,
      crateTex.map,
      crateTex.bumpMap,
      deckTex.map,
      deckTex.bumpMap
    );

    const boundaryMat = new THREE.MeshStandardMaterial({
      map: boundaryTex.map,
      bumpMap: boundaryTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.62,
      metalness: 0.35,
    });
    const jungleWallMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: this.isTDM ? 0.12 : 0.22,
      roughness: this.isTDM ? 0.56 : 0.78,
      metalness: this.isTDM ? 0.28 : 0.1,
    });
    const crateMat = new THREE.MeshStandardMaterial({
      map: crateTex.map,
      bumpMap: crateTex.bumpMap,
      bumpScale: 0.18,
      roughness: 0.54,
      metalness: 0.34,
    });
    const crateTrimMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.5,
    });
    const highGroundMat = new THREE.MeshStandardMaterial({
      map: deckTex.map,
      bumpMap: deckTex.bumpMap,
      bumpScale: 0.1,
      roughness: 0.54,
      metalness: 0.32,
    });
    const coverMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.12,
      color: 0xcbd5e1,
      roughness: 0.5,
      metalness: 0.36,
    });
    const trimCyanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.15,
      roughness: 0.22,
      metalness: 0.4,
    });
    const jungleCapMat = new THREE.MeshStandardMaterial({
      color: this.isTDM ? 0x64748b : 0x386655,
      roughness: 0.62,
      metalness: 0.24,
    });

    for (const box of boxes) {
      if (box.kind === 'tower' || box.kind === 'core') continue;

      const sx = box.max.x - box.min.x;
      const sy = box.max.y - box.min.y;
      const sz = box.max.z - box.min.z;
      const cx = (box.min.x + box.max.x) / 2;
      const cy = (box.min.y + box.max.y) / 2;
      const cz = (box.min.z + box.max.z) / 2;

      const mat =
        box.kind === 'boundary'
          ? boundaryMat
          : box.kind === 'crate'
            ? crateMat
            : box.kind === 'jungle_wall'
              ? jungleWallMat
              : box.kind === 'high_ground'
                ? highGroundMat
                : coverMat;

      // 依真實公尺數平鋪 UV，確保長牆、高塔與貨櫃箱表面紋理清晰銳利不拉扯！
      const tileScale =
        box.kind === 'crate'
          ? Math.max(2.6, Math.min(sx, sy, sz))
          : box.kind === 'high_ground'
            ? 3.2
            : 5.5;
      const mesh = new THREE.Mesh(createWorldTiledBoxGeometry(sx, sy, sz, tileScale), mat);
      mesh.position.set(cx, cy, cz);
      mesh.castShadow = box.kind !== 'boundary';
      mesh.receiveShadow = true;
      this.group.add(mesh);

      if (box.kind === 'jungle_wall') {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.24, 0.32, sz + 0.24), jungleCapMat);
        cap.position.set(cx, box.max.y + 0.1, cz);
        cap.receiveShadow = true;
        this.group.add(cap);
      } else if (box.kind === 'crate') {
        const topFrame = new THREE.Mesh(
          new THREE.BoxGeometry(sx + 0.12, 0.12, sz + 0.12),
          crateTrimMat
        );
        topFrame.position.set(cx, box.max.y - 0.04, cz);
        this.group.add(topFrame);
      } else if (box.kind === 'cover' || box.kind === 'high_ground') {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(sx + 0.06, 0.1, sz + 0.06), trimCyanMat);
        cap.position.set(cx, box.max.y - 0.02, cz);
        this.group.add(cap);
      }
    }
  }

  private buildRamps(ramps: RampCollider[]): void {
    if (ramps.length === 0) return;
    const rampMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d63,
      roughness: 0.62,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const edgeGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
    });
    for (const r of ramps) {
      const lowZ = r.highEnd === 'minZ' ? r.maxZ : r.minZ;
      const highZ = r.highEnd === 'minZ' ? r.minZ : r.maxZ;
      const positions = new Float32Array([
        r.minX, r.lowY, lowZ, r.maxX, r.lowY, lowZ, r.maxX, r.highY, highZ,
        r.minX, r.lowY, lowZ, r.maxX, r.highY, highZ, r.minX, r.highY, highZ,
      ]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, rampMat);
      mesh.receiveShadow = true;
      this.group.add(mesh);

      for (const sx of [r.minX, r.maxX]) {
        const sideVerts = new Float32Array([
          sx, r.lowY, lowZ,
          sx, r.lowY, highZ,
          sx, r.highY, highZ,
        ]);
        const sGeo = new THREE.BufferGeometry();
        sGeo.setAttribute('position', new THREE.BufferAttribute(sideVerts, 3));
        sGeo.computeVertexNormals();
        this.group.add(new THREE.Mesh(sGeo, sideMat));

        const len = Math.hypot(highZ - lowZ, r.highY - r.lowY);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, len), edgeGlowMat);
        strip.position.set(sx, (r.lowY + r.highY) / 2 + 0.08, (lowZ + highZ) / 2);
        const dz = highZ - lowZ;
        const dy = r.highY - r.lowY;
        strip.rotation.x = -Math.atan2(dy, dz);
        this.group.add(strip);
      }
    }
  }

  private buildPayloadTrack(arena: ArenaDefinition): void {
    const track = arena.payloadTrack;
    if (!track || track.length < 2) return;

    const railMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
    });
    const sleeperMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.42,
    });

    const up = new THREE.Vector3(0, 1, 0);
    let totalLen = 0;
    const segLens: number[] = [];
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1];
      const b = track[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      segLens.push(len);
      totalLen += len;

      const vA = new THREE.Vector3(a.x, a.y + 0.09, a.z);
      const vB = new THREE.Vector3(b.x, b.y + 0.09, b.z);
      const dir = vB.clone().sub(vA).normalize();
      const mid = vA.clone().add(vB).multiplyScalar(0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);

      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      for (const offset of [-0.95, 0.95]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, len, 6), railMat);
        rail.position.copy(mid).addScaledVector(side, offset);
        rail.quaternion.copy(quat);
        this.group.add(rail);
      }
      const centerLine = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len, 6), sleeperMat);
      centerLine.position.copy(mid);
      centerLine.quaternion.copy(quat);
      this.group.add(centerLine);
    }

    const cpRatio = arena.payloadCheckpointRatio ?? 0.48;
    const cpDist = totalLen * cpRatio;
    let acc = 0;
    let cpPos = track[0];
    let cpYaw = 0;
    for (let i = 0; i < segLens.length; i++) {
      if (acc + segLens[i] >= cpDist || i === segLens.length - 1) {
        const t = Math.max(0, Math.min(1, (cpDist - acc) / Math.max(0.01, segLens[i])));
        const a = track[i];
        const b = track[i + 1];
        cpPos = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
        };
        cpYaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
        break;
      }
      acc += segLens[i];
    }

    const buildGate = (pos: Vec3, yaw: number, color: number, scale = 1.0) => {
      const gate = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.9,
        roughness: 0.3,
      });
      const leftP = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.6 * scale, 0.45), mat);
      leftP.position.set(-3.2 * scale, 2.3 * scale, 0);
      const rightP = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.6 * scale, 0.45), mat);
      rightP.position.set(3.2 * scale, 2.3 * scale, 0);
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(6.85 * scale, 0.45, 0.5), mat);
      topBar.position.set(0, 4.6 * scale, 0);
      gate.add(leftP, rightP, topBar);
      gate.position.set(pos.x, pos.y, pos.z);
      gate.rotation.y = yaw;
      this.group.add(gate);
    };

    buildGate(cpPos, cpYaw, 0xfacc15, 0.95);
    const last = track[track.length - 1];
    const prev = track[track.length - 2];
    buildGate(last, Math.atan2(-(last.x - prev.x), -(last.z - prev.z)), 0x22c55e, 1.15);
  }

  private buildJumpPads(_arena: ArenaDefinition): void {}

  private buildHealthPacks(arena: ArenaDefinition): void {
    if (arena.healthPacks.length === 0) return;

    const padMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.4,
      metalness: 0.5,
    });
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 1.6,
    });

    for (const hp of arena.healthPacks) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 0.18, 16), padMat);
      base.position.set(hp.position.x, hp.position.y + 0.09, hp.position.z);
      this.group.add(base);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1.05, 24),
        new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(hp.position.x, hp.position.y + 0.2, hp.position.z);
      this.group.add(ring);

      const cross = new THREE.Group();
      cross.position.set(hp.position.x, hp.position.y + 1.05, hp.position.z);
      cross.add(
        new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.85, 0.28), crossMat),
        new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.28, 0.28), crossMat)
      );
      this.group.add(cross);
      this.healthPackMeshes.set(hp.id, cross);
      this.animatedCrystals.push({
        mesh: cross,
        baseY: hp.position.y + 1.05,
        speed: 1.8,
        phase: hp.position.x * 0.2,
      });
    }
  }

  private buildFountains(arena: ArenaDefinition): void {
    for (const f of arena.fountains) {
      const color = f.team === 'blue' ? 0x38bdf8 : 0xf87171;
      const baseColor = f.team === 'blue' ? 0x1d4ed8 : 0xb91c1c;

      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(f.radius, f.radius + 0.5, 0.26, 28),
        new THREE.MeshStandardMaterial({
          color: baseColor,
          emissive: baseColor,
          emissiveIntensity: 0.45,
          roughness: 0.4,
        })
      );
      pad.position.set(f.position.x, f.position.y + 0.13, f.position.z);
      pad.receiveShadow = true;
      this.group.add(pad);

      const glowRing = new THREE.Mesh(
        new THREE.RingGeometry(f.radius - 0.6, f.radius - 0.1, 32),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.set(f.position.x, f.position.y + 0.28, f.position.z);
      this.group.add(glowRing);
    }
  }

  /**
   * 競技場飄浮微光能量塵粒（大幅強化空氣景深與科技氛圍，僅 1 個 Draw Call 零負擔！）
   */
  private buildAmbientMotes(arena: ArenaDefinition): void {
    const count = 180;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [
      new THREE.Color(0x7dd3fc),
      new THREE.Color(0xfde68a),
      new THREE.Color(0xc4b5fd),
    ];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * arena.width * 0.85;
      positions[i * 3 + 1] = 2.5 + Math.random() * 18;
      positions[i * 3 + 2] = (Math.random() - 0.5) * arena.length * 0.85;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.32,
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ambientMotes = new THREE.Points(geo, mat);
    this.group.add(this.ambientMotes);
  }
}

import * as THREE from 'three';
import { Vec3 } from '../game/types/Team';

export type NetVfxEvent =
  | { k: 'beam'; a: Vec3; b: Vec3; c: number; r: number; d: number }
  | { k: 'cleave'; o: Vec3; y: number; r: number; arc: number; c: number }
  | { k: 'wave'; o: Vec3; r: number; c: number; d: number; ph: number }
  | { k: 'delay'; o: Vec3; r: number; c: number; d: number }
  | { k: 'zone'; o: Vec3; r: number; c: number; d: number }
  | { k: 'pillar'; o: Vec3; r: number; c: number }
  | { k: 'dome'; o: Vec3; r: number; c: number; d: number }
  | { k: 'chain'; a: Vec3; b: Vec3; c: number }
  | { k: 'burst'; o: Vec3; c: number; s: number }
  | { k: 'shatter'; o: Vec3; c: number }
  | { k: 'soundwave'; o: Vec3; y: number; r: number; c: number }
  | { k: 'musicfan'; o: Vec3; y: number; r: number };

const rVec = (v: Vec3): Vec3 => ({
  x: Math.round(v.x * 20) / 20,
  y: Math.round(v.y * 20) / 20,
  z: Math.round(v.z * 20) / 20,
});

interface TransientEffect {
  object: THREE.Object3D;
  age: number;
  duration: number;
  onUpdate?: (t: number, dt: number) => void;
}

/**
 * 輕量化 3D 程式特效管理器（無外部素材，全部使用 Three.js 幾何體與發光材質）
 * 負責：光束曳光、120° 近戰扇形揮砍、衝擊波、法陣落點預覽圈、寒霜場、星隕光柱、護盾格擋火花。
 */
export class VfxManager {
  public readonly group = new THREE.Group();
  private readonly effects: TransientEffect[] = [];
  private recording = false;
  private readonly recordedEvents: NetVfxEvent[] = [];

  // 法師即時地面預覽圈（可隨視線切換位置與半徑）
  private readonly groundPreviewGroup = new THREE.Group();
  private readonly previewOuterRing: THREE.Mesh;
  private readonly previewFill: THREE.Mesh;
  private previewVisible = false;

  constructor() {
    const outerGeo = new THREE.RingGeometry(0.92, 1.0, 48);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xd8b4fe,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.previewOuterRing = new THREE.Mesh(outerGeo, outerMat);
    this.previewOuterRing.rotation.x = -Math.PI / 2;

    const fillGeo = new THREE.CircleGeometry(0.92, 48);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.previewFill = new THREE.Mesh(fillGeo, fillMat);
    this.previewFill.rotation.x = -Math.PI / 2;

    this.groundPreviewGroup.add(this.previewOuterRing, this.previewFill);
    this.groundPreviewGroup.visible = false;
    this.group.add(this.groundPreviewGroup);
  }

  public setGroundPreview(
    visible: boolean,
    position?: Vec3,
    radius = 3.2,
    color = 0xc084fc,
    highlighted = false
  ): void {
    this.previewVisible = visible;
    this.groundPreviewGroup.visible = visible;
    if (!visible || !position) return;

    this.groundPreviewGroup.position.set(position.x, position.y + 0.08, position.z);
    this.groundPreviewGroup.scale.set(radius, 1, radius);

    const outerMat = this.previewOuterRing.material as THREE.MeshBasicMaterial;
    const fillMat = this.previewFill.material as THREE.MeshBasicMaterial;
    outerMat.color.setHex(color);
    fillMat.color.setHex(color);
    outerMat.opacity = highlighted ? 0.95 : 0.55;
    fillMat.opacity = highlighted ? 0.28 : 0.12;
  }

  public setRecording(enabled: boolean): void {
    this.recording = enabled;
    if (!enabled) this.recordedEvents.length = 0;
  }

  public consumeRecordedEvents(): NetVfxEvent[] {
    if (this.recordedEvents.length === 0) return [];
    return this.recordedEvents.splice(0, this.recordedEvents.length);
  }

  private record(ev: NetVfxEvent): void {
    if (!this.recording || this.recordedEvents.length >= 64) return;
    this.recordedEvents.push(ev);
  }

  public replayNetworkEvents(events: NetVfxEvent[]): void {
    const prevRec = this.recording;
    this.recording = false;
    for (const ev of events) {
      if (ev.k === 'beam') this.spawnBeam(ev.a, ev.b, ev.c, ev.r, ev.d);
      else if (ev.k === 'cleave') this.spawnMeleeCleave(ev.o, ev.y, ev.r, ev.arc, ev.c);
      else if (ev.k === 'wave') this.spawnShockwave(ev.o, ev.r, ev.c, ev.d, ev.ph);
      else if (ev.k === 'delay') this.spawnDelayedRing(ev.o, ev.r, ev.c, ev.d);
      else if (ev.k === 'zone') this.spawnPersistentZone(ev.o, ev.r, ev.c, ev.d);
      else if (ev.k === 'pillar') this.spawnSkyPillar(ev.o, ev.r, ev.c);
      else if (ev.k === 'dome') this.spawnDomeField(ev.o, ev.r, ev.c, ev.d);
      else if (ev.k === 'chain') this.spawnChainBolt(ev.a, ev.b, ev.c);
      else if (ev.k === 'burst') this.spawnImpactBurst(ev.o, ev.c, ev.s);
      else if (ev.k === 'shatter') this.spawnDeathShatter(ev.o, ev.c);
      else if (ev.k === 'soundwave') this.spawnRisingSoundWave(ev.o, ev.y, ev.r, ev.c);
      else if (ev.k === 'musicfan') this.spawnMusicFanWave(ev.o, ev.y, ev.r);
    }
    this.recording = prevRec;
  }

  public spawnBeam(
    start: Vec3,
    end: Vec3,
    color: number,
    radius = 0.055,
    duration = 0.14
  ): void {
    this.record({ k: 'beam', a: rVec(start), b: rVec(end), c: color, r: radius, d: duration });
    const p1 = new THREE.Vector3(start.x, start.y, start.z);
    const p2 = new THREE.Vector3(end.x, end.y, end.z);
    const dir = p2.clone().sub(p1);
    const len = dir.length();
    if (len < 0.05) return;

    const holder = new THREE.Group();
    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.clone().normalize()
    );

    // 外層疊加發光能量鞘
    const outerGeo = new THREE.CylinderGeometry(radius * 1.45, radius * 1.45, len, 7);
    const outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerMesh = new THREE.Mesh(outerGeo, outerMat);
    outerMesh.position.copy(mid);
    outerMesh.quaternion.copy(quat);

    // 內層高溫純白核心光束
    const coreGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, len, 6);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.copy(mid);
    coreMesh.quaternion.copy(quat);

    // 槍口瞬閃能量星芒
    const flashGeo = new THREE.OctahedronGeometry(Math.max(0.14, radius * 3.2), 0);
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashMesh = new THREE.Mesh(flashGeo, flashMat);
    flashMesh.position.copy(p1);

    holder.add(outerMesh, coreMesh, flashMesh);

    this.addEffect(holder, duration, (t) => {
      const fade = 1 - t;
      outerMat.opacity = 0.85 * fade;
      coreMat.opacity = 0.98 * fade;
      outerMesh.scale.set(1 - t * 0.55, 1, 1 - t * 0.55);
      coreMesh.scale.set(1 - t * 0.7, 1, 1 - t * 0.7);
      const flashFade = Math.max(0, 1 - t * 2.4);
      flashMat.opacity = flashFade;
      const fs = 0.7 + t * 1.6;
      flashMesh.scale.set(fs, fs, fs);
    });
  }

  /**
   * 雙層疊加發光近戰扇形揮砍弧光（內層冷白鋒刃＋外層彩色光尾）
   */
  public spawnMeleeCleave(
    origin: Vec3,
    facingYaw: number,
    range: number,
    arcRad: number,
    color = 0x60a5fa
  ): void {
    this.record({ k: 'cleave', o: rVec(origin), y: +facingYaw.toFixed(2), r: range, arc: +arcRad.toFixed(2), c: color });
    const geo = new THREE.RingGeometry(range * 0.34, range, 24, 1, -arcRad / 2, arcRad);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;

    const edgeGeo = new THREE.RingGeometry(range * 0.86, range * 1.02, 24, 1, -arcRad / 2, arcRad);
    const edgeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
    edgeMesh.rotation.x = -Math.PI / 2;
    edgeMesh.position.y = 0.03;

    const holder = new THREE.Group();
    holder.position.set(origin.x, origin.y + 1.05, origin.z);
    holder.rotation.y = facingYaw + Math.PI / 2;
    holder.add(mesh, edgeMesh);

    this.addEffect(holder, 0.24, (t) => {
      mat.opacity = 0.78 * (1 - t);
      edgeMat.opacity = 0.9 * (1 - t);
      const s = 0.85 + t * 0.28;
      holder.scale.set(s, 1, s);
    });
  }

  /**
   * 地面雙層疊加發光衝擊波（裂地重擊／火箭重爆／星界爆破引爆）
   */
  public spawnShockwave(
    center: Vec3,
    maxRadius: number,
    color: number,
    duration = 0.45,
    pillarHeight = 0
  ): void {
    this.record({ k: 'wave', o: rVec(center), r: maxRadius, c: color, d: duration, ph: pillarHeight });
    const holder = new THREE.Group();
    holder.position.set(center.x, center.y + 0.1, center.z);

    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 40);
    const ringMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    holder.add(ring);

    const innerGeo = new THREE.RingGeometry(0.88, 1.0, 36);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(innerGeo, innerMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.04;
    holder.add(innerRing);

    let pillarMat: THREE.MeshBasicMaterial | null = null;
    let pillar: THREE.Mesh | null = null;
    if (pillarHeight > 0) {
      const pGeo = new THREE.CylinderGeometry(maxRadius * 0.42, maxRadius * 0.76, pillarHeight, 18, 1, true);
      pillarMat = new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      pillar = new THREE.Mesh(pGeo, pillarMat);
      pillar.position.y = pillarHeight / 2;
      holder.add(pillar);
    }

    this.addEffect(holder, duration, (t) => {
      const ease = Math.sin(t * Math.PI * 0.5);
      const r = maxRadius * (0.22 + 0.86 * ease);
      ring.scale.set(r, r, 1);
      ringMat.opacity = 0.92 * (1 - t);
      const ir = maxRadius * (0.14 + 0.72 * t);
      innerRing.scale.set(ir, ir, 1);
      innerMat.opacity = 0.85 * Math.max(0, 1 - t * 1.25);
      if (pillar && pillarMat) {
        pillarMat.opacity = 0.62 * (1 - t);
        pillar.scale.set(1 - t * 0.32, 1 + t * 0.25, 1 - t * 0.32);
      }
    });
  }

  /**
   * 延遲引爆法陣倒數特效（如星語右鍵 0.5 秒星界爆破）
   */
  public spawnDelayedRing(
    center: Vec3,
    radius: number,
    color: number,
    duration: number
  ): void {
    this.record({ k: 'delay', o: rVec(center), r: radius, c: color, d: duration });
    const holder = new THREE.Group();
    holder.position.set(center.x, center.y + 0.09, center.z);

    const outer = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.18, radius, 40),
      new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    outer.rotation.x = -Math.PI / 2;

    const innerMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const inner = new THREE.Mesh(new THREE.CircleGeometry(radius, 40), innerMat);
    inner.rotation.x = -Math.PI / 2;
    inner.scale.set(0.05, 0.05, 1);

    holder.add(outer, inner);

    this.addEffect(holder, duration, (t) => {
      const s = 0.08 + t * 0.92;
      inner.scale.set(s, s, 1);
      innerMat.opacity = 0.18 + t * 0.4;
    });
  }

  /**
   * 持續型地面領域特效（寒霜力場／星隕風暴外框）
   */
  public spawnPersistentZone(
    center: Vec3,
    radius: number,
    color: number,
    duration: number
  ): void {
    this.record({ k: 'zone', o: rVec(center), r: radius, c: color, d: duration });
    const holder = new THREE.Group();
    holder.position.set(center.x, center.y + 0.07, center.z);

    const ringMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.22, radius, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;

    const fillMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const fill = new THREE.Mesh(new THREE.CircleGeometry(radius - 0.2, 48), fillMat);
    fill.rotation.x = -Math.PI / 2;

    holder.add(ring, fill);

    this.addEffect(holder, duration, (t, dt) => {
      ring.rotation.z += dt * 1.1;
      const fade = t > 0.85 ? (1 - t) / 0.15 : 1;
      ringMat.opacity = 0.85 * fade;
      fillMat.opacity = (0.18 + 0.06 * Math.sin(t * 18)) * fade;
    });
  }

  /**
   * 星隕風暴單道從天而降光柱
   */
  public spawnSkyPillar(center: Vec3, radius = 1.1, color = 0xe879f9): void {
    this.record({ k: 'pillar', o: rVec(center), r: radius, c: color });
    const height = 22;
    const geo = new THREE.CylinderGeometry(radius * 0.4, radius, height, 10);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(center.x, center.y + height / 2, center.z);

    this.addEffect(mesh, 0.36, (t) => {
      mat.opacity = 0.85 * (1 - t);
      const s = 1 - t * 0.5;
      mesh.scale.set(s, 1, s);
    });
  }

  /**
   * 英雄陣亡碎裂光爆特效（10 塊飛散立體能量碎片＋上升消散光柱＋地面衝擊環，不再憑空消失！）
   */
  public spawnDeathShatter(center: Vec3, color: number): void {
    this.record({ k: 'shatter', o: rVec(center), c: color });
    const prevRec = this.recording;
    this.recording = false;
    this.spawnShockwave(center, 4.6, color, 0.55, 3.8);
    this.recording = prevRec;

    const holder = new THREE.Group();
    holder.position.set(center.x, center.y + 1.0, center.z);

    const shards: Array<{
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      vx: number;
      vy: number;
      vz: number;
      rx: number;
      ry: number;
    }> = [];

    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : color,
        transparent: true,
        opacity: 0.95,
      });
      const size = 0.14 + Math.random() * 0.16;
      const geo =
        i % 2 === 0
          ? new THREE.OctahedronGeometry(size, 0)
          : new THREE.BoxGeometry(size * 1.4, size * 0.7, size);
      const mesh = new THREE.Mesh(geo, mat);
      const angle = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = 3.2 + Math.random() * 5.0;
      mesh.position.set(
        (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.5
      );
      holder.add(mesh);
      shards.push({
        mesh,
        mat,
        vx: Math.cos(angle) * speed,
        vy: 3.5 + Math.random() * 4.5,
        vz: Math.sin(angle) * speed,
        rx: (Math.random() - 0.5) * 12,
        ry: (Math.random() - 0.5) * 12,
      });
    }

    this.addEffect(holder, 0.85, (t, dt) => {
      for (const s of shards) {
        s.vy -= 14.5 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y = Math.max(-0.92, s.mesh.position.y + s.vy * dt);
        s.mesh.position.z += s.vz * dt;
        s.mesh.rotation.x += s.rx * dt;
        s.mesh.rotation.y += s.ry * dt;
        s.mat.opacity = Math.max(0, 1 - t * t);
        const sc = 1 - t * 0.65;
        s.mesh.scale.set(sc, sc, sc);
      }
    });
  }

  /**
   * 泰坦 360° 透明球形防禦穹頂特效
   */
  public spawnDomeField(center: Vec3, radius: number, color: number, duration: number): void {
    this.record({ k: 'dome', o: rVec(center), r: radius, c: color, d: duration });
    const holder = new THREE.Group();
    holder.position.set(center.x, center.y, center.z);

    const shellMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
      shellMat
    );
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xccfbf1,
      wireframe: true,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const wire = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.005, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      wireMat
    );
    const ringMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const baseRing = new THREE.Mesh(new THREE.RingGeometry(radius - 0.22, radius, 40), ringMat);
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = 0.08;

    holder.add(shell, wire, baseRing);

    this.addEffect(holder, duration, (t, dt) => {
      wire.rotation.y += dt * 0.45;
      const fade = t > 0.85 ? (1 - t) / 0.15 : 1;
      shellMat.opacity = (0.18 + 0.04 * Math.sin(t * 16)) * fade;
      wireMat.opacity = 0.36 * fade;
      ringMat.opacity = 0.85 * fade;
    });
  }

  /**
   * 雷鳴四段折線高壓閃電電弧（疊加發光＋白熱核心）
   */
  public spawnChainBolt(from: Vec3, to: Vec3, color = 0xfef08a): void {
    this.record({ k: 'chain', a: rVec(from), b: rVec(to), c: color });
    const prevRec = this.recording;
    this.recording = false;
    const segments = 4;
    const pts: Vec3[] = [from];
    const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    const jitter = Math.min(1.4, Math.max(0.35, dist * 0.09));
    for (let i = 1; i < segments; i++) {
      const ratio = i / segments;
      pts.push({
        x: from.x + (to.x - from.x) * ratio + (Math.random() - 0.5) * jitter * 2,
        y: from.y + (to.y - from.y) * ratio + (Math.random() - 0.35) * jitter * 1.4,
        z: from.z + (to.z - from.z) * ratio + (Math.random() - 0.5) * jitter * 2,
      });
    }
    pts.push(to);
    for (let i = 0; i < segments; i++) {
      this.spawnBeam(pts[i], pts[i + 1], color, 0.068, 0.2);
    }
    this.recording = prevRec;
  }

  /**
   * 律動 Q：從地面逐漸升高的立體音浪柱群（由近到遠依序拔地而起！）
   */
  public spawnRisingSoundWave(
    origin: Vec3,
    facingYaw: number,
    range = 9.5,
    color = 0x4ade80
  ): void {
    this.record({ k: 'soundwave', o: rVec(origin), y: +facingYaw.toFixed(2), r: range, c: color });
    const holder = new THREE.Group();
    holder.position.set(origin.x, origin.y, origin.z);
    holder.rotation.y = facingYaw;

    const bars: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; row: number; maxH: number }> = [];
    const palette = [color, 0x38bdf8, 0xfacc15, 0xf472b6];
    for (let row = 0; row < 4; row++) {
      const dist = 2.0 + row * (range / 4.2);
      const maxH = 1.4 + row * 0.95;
      const spread = 1.4 + row * 0.9;
      for (let col = -2; col <= 2; col++) {
        const mat = new THREE.MeshBasicMaterial({
          color: palette[(row + Math.abs(col)) % palette.length],
          transparent: true,
          opacity: 0.85,
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1, 0.42), mat);
        mesh.position.set((col / 2) * spread, 0.05, -dist);
        mesh.scale.set(1, 0.05, 1);
        holder.add(mesh);
        bars.push({ mesh, mat, row, maxH });
      }
    }

    this.addEffect(holder, 0.65, (t) => {
      for (const b of bars) {
        const delay = b.row * 0.14;
        const localT = Math.max(0, Math.min(1, (t - delay) / 0.52));
        const rise = Math.sin(localT * Math.PI);
        const h = Math.max(0.05, b.maxH * rise);
        b.mesh.scale.y = h;
        b.mesh.position.y = h * 0.5;
        b.mat.opacity = 0.88 * Math.max(0, 1 - localT * 0.95);
      }
    });
  }

  /**
   * 律動左鍵：充滿音樂節奏感的多彩扇形波動光紋
   */
  public spawnMusicFanWave(origin: Vec3, facingYaw: number, range = 10.5): void {
    this.record({ k: 'musicfan', o: rVec(origin), y: +facingYaw.toFixed(2), r: range });
    const holder = new THREE.Group();
    holder.position.set(origin.x, origin.y + 1.0, origin.z);
    holder.rotation.y = facingYaw + Math.PI / 2;

    const colors = [0x4ade80, 0x38bdf8, 0xfde047];
    const rings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }> = [];
    const arc = (110 * Math.PI) / 180;
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      });
      const rIn = range * (0.2 + i * 0.25);
      const mesh = new THREE.Mesh(new THREE.RingGeometry(rIn, rIn + 0.45, 22, 1, -arc / 2, arc), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = (i - 1) * 0.18;
      holder.add(mesh);
      rings.push({ mesh, mat, phase: i * 0.15 });
    }

    this.addEffect(holder, 0.36, (t) => {
      for (const r of rings) {
        const lt = Math.max(0, Math.min(1, (t - r.phase) / 0.72));
        const s = 0.7 + lt * 0.52;
        r.mesh.scale.set(s, s, 1);
        r.mat.opacity = 0.82 * (1 - lt);
      }
    });
  }

  /**
   * 命中／護盾格擋／爆炸多粒子飛濺火花（核心爆閃＋8 道高速飛散火花粒子！）
   */
  public spawnImpactBurst(point: Vec3, color: number, scale = 0.55): void {
    this.record({ k: 'burst', o: rVec(point), c: color, s: scale });
    const holder = new THREE.Group();
    holder.position.set(point.x, point.y, point.z);

    // 1. 中心高溫爆閃核心
    const coreGeo = new THREE.OctahedronGeometry(scale * 0.65, 0);
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    holder.add(core);

    // 2. 外圈彩色能量爆裂球
    const glowGeo = new THREE.OctahedronGeometry(scale, 0);
    const glowMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    holder.add(glow);

    // 3. 飛散火花針群（依尺度 5~9 顆，帶重力拋物線飛濺）
    const sparkCount = scale >= 0.8 ? 9 : 6;
    const sparks: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; vel: THREE.Vector3 }> = [];
    for (let i = 0; i < sparkCount; i++) {
      const sGeo = new THREE.BoxGeometry(scale * 0.14, scale * 0.14, scale * 0.55);
      const sMat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : color,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sm = new THREE.Mesh(sGeo, sMat);
      const theta = (i / sparkCount) * Math.PI * 2 + Math.random() * 0.5;
      const elev = 0.25 + Math.random() * 0.95;
      const spd = (4.5 + Math.random() * 6.5) * Math.max(0.75, scale);
      const vel = new THREE.Vector3(
        Math.cos(theta) * spd,
        elev * spd,
        Math.sin(theta) * spd
      );
      sm.lookAt(vel);
      holder.add(sm);
      sparks.push({ mesh: sm, mat: sMat, vel });
    }

    this.addEffect(holder, 0.28, (t, dt) => {
      const s = 0.55 + t * 1.45;
      core.scale.set(s * 0.8, s * 0.8, s * 0.8);
      glow.scale.set(s, s, s);
      glow.rotation.y += dt * 10;
      coreMat.opacity = Math.max(0, 1 - t * 1.6);
      glowMat.opacity = 0.82 * (1 - t);

      for (const sp of sparks) {
        sp.vel.y -= 18 * dt;
        sp.mesh.position.addScaledVector(sp.vel, dt);
        sp.mat.opacity = Math.max(0, 1 - t);
        const sc = Math.max(0.1, 1 - t * 0.7);
        sp.mesh.scale.set(sc, sc, sc);
      }
    });
  }

  public update(dt: number): void {
    if (this.previewVisible) {
      this.previewOuterRing.rotation.z += dt * 1.4;
    }

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age += dt;
      const t = Math.min(1, fx.age / fx.duration);
      fx.onUpdate?.(t, dt);

      if (fx.age >= fx.duration) {
        this.group.remove(fx.object);
        this.disposeObject(fx.object);
        this.effects.splice(i, 1);
      }
    }
  }

  private addEffect(
    object: THREE.Object3D,
    duration: number,
    onUpdate?: (t: number, dt: number) => void
  ): void {
    this.group.add(object);
    this.effects.push({ object, age: 0, duration, onUpdate });
  }

  private disposeObject(obj: THREE.Object3D): void {
    obj.traverse((child) => {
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

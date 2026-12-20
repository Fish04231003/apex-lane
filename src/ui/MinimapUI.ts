import { Hero } from '../entities/Hero';
import { Minion } from '../entities/Minion';
import { Tower } from '../entities/Tower';
import { ArenaDefinition } from '../game/map/ArenaData';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { Team, Vec3 } from '../game/types/Team';

interface VisionProvider {
  pos: Vec3;
  range: number;
}

/**
 * 雙模式即時戰術小地圖（左上角，含真實團隊戰爭迷霧視野！）
 * - 自動適配「220×220 經典三路推塔」與「96×76 CS:GO／特戰英豪風格團隊殲滅戰」
 * - 支援玩家自由選擇藍隊或紅隊，永遠以玩家所屬隊伍計算真實視野迷霧！
 */
export class MinimapUI {
  private readonly wrapperEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private arena: ArenaDefinition;
  private readonly mapW = 196;
  private readonly mapH = 196;

  constructor(root: HTMLElement, arena: ArenaDefinition) {
    this.arena = arena;
    this.wrapperEl = document.createElement('div');
    this.wrapperEl.className = 'hud-minimap hidden';

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'minimap-title';
    this.wrapperEl.appendChild(this.titleEl);

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.mapW;
    this.canvas.height = this.mapH;
    this.ctx = this.canvas.getContext('2d')!;
    this.wrapperEl.appendChild(this.canvas);

    root.appendChild(this.wrapperEl);
    this.setArena(arena);
  }

  public setArena(arena: ArenaDefinition): void {
    this.arena = arena;
    this.titleEl.textContent =
      arena.mode === 'payload_escort'
        ? '護送推進小地圖 (運載車軌道)'
        : arena.mode === 'elimination'
          ? '殲滅戰術小地圖 (136×104)'
          : arena.mode === 'team_deathmatch'
            ? '團隊戰鬥小地圖 (A / MID / B)'
            : '5v5 三路戰術小地圖';
  }

  public setVisible(visible: boolean): void {
    this.wrapperEl.classList.toggle('hidden', !visible);
  }

  private toPxX(x: number): number {
    return ((x + this.arena.width / 2) / this.arena.width) * this.mapW;
  }

  private toPxY(z: number): number {
    return ((z + this.arena.length / 2) / this.arena.length) * this.mapH;
  }

  private toPxRadius(worldR: number): number {
    return (worldR / Math.max(this.arena.width, this.arena.length)) * this.mapW;
  }

  private isVisibleToTeam(
    targetPos: Vec3,
    providers: VisionProvider[],
    world: CollisionWorld
  ): boolean {
    const targetEye: Vec3 = { x: targetPos.x, y: targetPos.y + 1.4, z: targetPos.z };
    for (const p of providers) {
      const dx = targetPos.x - p.pos.x;
      const dz = targetPos.z - p.pos.z;
      if (dx * dx + dz * dz > p.range * p.range) continue;
      if (world.hasLineOfSight(p.pos, targetEye)) {
        return true;
      }
    }
    return false;
  }

  public update(
    playerPos: Vec3,
    playerYaw: number,
    playerTeam: Team,
    towers: Tower[],
    minions: Minion[],
    heroes: Hero[],
    playerId: string,
    world: CollisionWorld,
    availableHealthPackIds: Set<string>,
    payloadPos?: Vec3 | null
  ): void {
    const ctx = this.ctx;
    const isPayload = this.arena.mode === 'payload_escort';
    const isTDM =
      this.arena.mode === 'team_deathmatch' || this.arena.mode === 'elimination' || isPayload;

    // 1. 收集「玩家所屬陣營」的所有即時視野提供者
    const visionProviders: VisionProvider[] = [];
    for (const h of heroes) {
      if (h.alive && h.team === playerTeam) {
        visionProviders.push({
          pos: { x: h.position.x, y: h.position.y + 1.6, z: h.position.z },
          range: isTDM ? 28 : 30,
        });
      }
    }
    for (const m of minions) {
      if (m.alive && m.team === playerTeam) {
        visionProviders.push({
          pos: { x: m.position.x, y: m.position.y + 1.2, z: m.position.z },
          range: 19,
        });
      }
    }
    for (const t of towers) {
      if (t.alive && t.team === playerTeam) {
        visionProviders.push({
          pos: { x: t.position.x, y: 4.5, z: t.position.z },
          range: 26,
        });
      }
    }
    const myCore = this.arena.cores.find((c) => c.team === playerTeam);
    if (myCore) {
      visionProviders.push({
        pos: { x: myCore.position.x, y: 4.5, z: myCore.position.z },
        range: 28,
      });
    }

    // 2. 背景底圖
    ctx.fillStyle = isTDM ? '#121822' : '#091314';
    ctx.fillRect(0, 0, this.mapW, this.mapH);

    if (!isTDM) {
      // 河道與三路
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.36)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(this.toPxX(-96), this.toPxY(-96));
      ctx.lineTo(this.toPxX(96), this.toPxY(96));
      ctx.stroke();

      ctx.strokeStyle = '#253142';
      ctx.lineWidth = 12;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.toPxX(-88), this.toPxY(76));
      ctx.lineTo(this.toPxX(-88), this.toPxY(-88));
      ctx.lineTo(this.toPxX(76), this.toPxY(-88));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(this.toPxX(-76), this.toPxY(88));
      ctx.lineTo(this.toPxX(88), this.toPxY(88));
      ctx.lineTo(this.toPxX(88), this.toPxY(-76));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(this.toPxX(-78), this.toPxY(78));
      ctx.lineTo(this.toPxX(78), this.toPxY(-78));
      ctx.stroke();
    } else if (isPayload && this.arena.payloadTrack && this.arena.payloadTrack.length >= 2) {
      // 護送推進模式：繪製完整多拐蜿蜒推進軌道虛線！
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      this.arena.payloadTrack.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(this.toPxX(pt.x), this.toPxY(pt.z));
        else ctx.lineTo(this.toPxX(pt.x), this.toPxY(pt.z));
      });
      ctx.stroke();
      ctx.restore();
    } else {
      // TDM 中線與出生區微色帶
      ctx.fillStyle = 'rgba(220, 38, 38, 0.16)';
      ctx.fillRect(0, 0, this.mapW, this.toPxY(-24));
      ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
      ctx.fillRect(0, this.toPxY(24), this.mapW, this.mapH - this.toPxY(24));
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, this.mapH / 2);
      ctx.lineTo(this.mapW, this.mapH / 2);
      ctx.stroke();
    }

    // 3. 我方即時共享視野亮圈
    ctx.fillStyle =
      playerTeam === 'blue' ? 'rgba(56, 189, 248, 0.12)' : 'rgba(248, 113, 113, 0.12)';
    for (const p of visionProviders) {
      ctx.beginPath();
      ctx.arc(this.toPxX(p.pos.x), this.toPxY(p.pos.z), this.toPxRadius(p.range), 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. 高牆、高台與戰術箱
    for (const box of this.arena.boxes) {
      if (box.kind !== 'jungle_wall' && box.kind !== 'crate' && box.kind !== 'high_ground') continue;
      const x = this.toPxX(box.min.x);
      const y = this.toPxY(box.min.z);
      const w = Math.max(2, this.toPxX(box.max.x) - x);
      const h = Math.max(2, this.toPxY(box.max.z) - y);
      ctx.fillStyle =
        box.kind === 'crate' ? '#b47a47' : box.kind === 'high_ground' ? '#334155' : '#1f2b3a';
      ctx.fillRect(x, y, w, h);
    }

    // 5. TDM / 殲滅 / 推進 定時治療包
    for (const hp of this.arena.healthPacks) {
      if (!availableHealthPackIds.has(hp.id)) continue;
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(this.toPxX(hp.position.x), this.toPxY(hp.position.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5b. 護送推進運載車即時位置（黃色菱形高亮！）
    if (payloadPos) {
      const cx = this.toPxX(payloadPos.x);
      const cy = this.toPxY(payloadPos.z);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-4.5, -4.5, 9, 9);
      ctx.strokeRect(-4.5, -4.5, 9, 9);
      ctx.restore();
    }

    // 6. 存活防禦塔與雙主堡
    for (const t of towers) {
      if (!t.alive) continue;
      const px = this.toPxX(t.position.x);
      const py = this.toPxY(t.position.z);
      ctx.fillStyle = t.team === 'blue' ? '#38bdf8' : '#f87171';
      ctx.fillRect(px - 3, py - 3, 6, 6);
    }

    for (const c of this.arena.cores) {
      const px = this.toPxX(c.position.x);
      const py = this.toPxY(c.position.z);
      ctx.fillStyle = c.team === 'blue' ? '#60a5fa' : '#ef4444';
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // 7. 兵線小兵（敵方需在我方視野內才現形！）
    for (const m of minions) {
      if (!m.alive) continue;
      if (m.team !== playerTeam && !this.isVisibleToTeam(m.position, visionProviders, world)) {
        continue;
      }
      ctx.fillStyle = m.team === 'blue' ? '#7dd3fc' : '#fca5a5';
      ctx.beginPath();
      ctx.arc(this.toPxX(m.position.x), this.toPxY(m.position.z), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8. 全場英雄（隊友永遠可見；敵人必須未潛行且處於我方視野內才現形！）
    for (const h of heroes) {
      if (!h.alive || h.id === playerId) continue;
      if (h.team !== playerTeam) {
        if (h.stealthTimer > 0) continue;
        if (!this.isVisibleToTeam(h.position, visionProviders, world)) continue;
      }
      const px = this.toPxX(h.position.x);
      const py = this.toPxY(h.position.z);
      ctx.fillStyle = h.team === 'blue' ? '#38bdf8' : '#ef4444';
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // 9. 玩家本人＋方向扇形
    const ppx = this.toPxX(playerPos.x);
    const ppy = this.toPxY(playerPos.z);
    const canvasAngle = -Math.PI / 2 - playerYaw;

    ctx.fillStyle = 'rgba(250, 204, 21, 0.32)';
    ctx.beginPath();
    ctx.moveTo(ppx, ppy);
    ctx.arc(ppx, ppy, 16, canvasAngle - 0.45, canvasAngle + 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(ppx, ppy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 區域名稱標記
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
    if (isTDM) {
      ctx.fillText('A區', 16, this.mapH / 2 + 4);
      ctx.fillText('中路', this.mapW / 2 - 10, this.mapH / 2 + 4);
      ctx.fillText('B區', this.mapW - 32, this.mapH / 2 + 4);
    } else if (isPayload && this.arena.payloadTrack && this.arena.payloadTrack.length >= 2) {
      // 護送推進模式：繪製完整多拐蜿蜒推進軌道虛線！
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      this.arena.payloadTrack.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(this.toPxX(pt.x), this.toPxY(pt.z));
        else ctx.lineTo(this.toPxX(pt.x), this.toPxY(pt.z));
      });
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillText('上路', 14, 20);
      ctx.fillText('中路', this.mapW / 2 - 10, this.mapH / 2 + 4);
      ctx.fillText('下路', this.mapW - 34, this.mapH - 12);
    }
  }
}

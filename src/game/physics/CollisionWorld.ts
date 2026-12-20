import { ArenaDefinition, BoxCollider, RampCollider } from '../map/ArenaData';
import { clamp, crossVec3, dotVec3, subVec3, Vec3 } from '../types/Team';

export interface CharacterMoveResult {
  position: Vec3;
  velocity: Vec3;
  grounded: boolean;
  onHighGround: boolean;
}

export interface RaycastHit {
  distance: number;
  point: Vec3;
  colliderId: string;
}

export interface RaycastOptions {
  filter?: 'camera' | 'movement' | 'all';
  ignoreRamps?: boolean;
}

interface Triangle {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  colliderId: string;
}

/**
 * 純數學物理碰撞世界（不依賴 Three.js）
 * 負責：角色膠囊與靜態盒體／斜坡碰撞解析、平滑上下坡、以及鏡頭與彈道共用的精準射線檢測。
 */
export class CollisionWorld {
  private readonly boxes: BoxCollider[];
  private readonly ramps: RampCollider[];
  private readonly rampTriangles: Triangle[];
  private readonly highGroundY: number;

  constructor(arena: ArenaDefinition) {
    this.boxes = [...arena.boxes];
    this.ramps = arena.ramps;
    this.highGroundY = arena.highGroundY;
    this.rampTriangles = this.buildRampTriangles(arena.ramps);
  }

  public addDynamicBox(box: BoxCollider): void {
    this.removeDynamicBox(box.id);
    this.boxes.push(box);
  }

  public removeDynamicBox(colliderId: string): void {
    const idx = this.boxes.findIndex((b) => b.id === colliderId);
    if (idx >= 0) this.boxes.splice(idx, 1);
  }

  /**
   * 動態啟用／停用特定碰撞箱（例如防禦塔被摧毀後移除阻擋）
   */
  public setBoxActive(colliderId: string, active: boolean): void {
    const box = this.boxes.find((b) => b.id === colliderId);
    if (box) {
      box.blocksMovement = active;
      box.blocksCamera = active;
    }
  }

  /**
   * 計算斜坡在特定 z 座標上的斜面高度
   */
  public getRampSurfaceY(ramp: RampCollider, z: number): number {
    const cz = clamp(z, ramp.minZ, ramp.maxZ);
    const span = ramp.maxZ - ramp.minZ;
    if (span <= 1e-6) return ramp.highY;
    const t =
      ramp.highEnd === 'minZ'
        ? (ramp.maxZ - cz) / span
        : (cz - ramp.minZ) / span;
    return ramp.lowY + clamp(t, 0, 1) * (ramp.highY - ramp.lowY);
  }

  /**
   * 解析角色單一物理步進（水平滑牆 + 斜坡平滑攀爬 + 跳躍與著地貼合）
   */
  public moveCharacter(
    currentPos: Vec3,
    currentVel: Vec3,
    dt: number,
    radius: number,
    height: number,
    wasGrounded: boolean,
    stepHeight = 0.65
  ): CharacterMoveResult {
    let nx = currentPos.x + currentVel.x * dt;
    let nz = currentPos.z + currentVel.z * dt;
    let ny = currentPos.y + currentVel.y * dt;
    let vx = currentVel.x;
    let vy = currentVel.y;
    let vz = currentVel.z;

    // 1. 水平方向碰撞解析（2 次迭代避免牆角卡死）
    for (let iter = 0; iter < 2; iter++) {
      // 1a. 靜態盒體（牆壁、高台側面、掩體、塔、主堡）
      for (const box of this.boxes) {
        if (!box.blocksMovement) continue;
        // 若盒體頂部在可跨步高度內，交由垂直抬升處理而不做水平阻擋
        if (box.max.y <= currentPos.y + stepHeight) continue;
        // 若角色完全在盒體下方或上方則不碰撞
        if (box.min.y >= currentPos.y + height - 0.05) continue;

        const pushed = this.pushCircleOutOfRect(
          nx,
          nz,
          radius,
          box.min.x,
          box.max.x,
          box.min.z,
          box.max.z
        );
        if (pushed) {
          nx = pushed.x;
          nz = pushed.z;
        }
      }

      // 1b. 斜坡側面阻擋（從低處側撞斜坡高段時不可穿透；順著斜坡走則放行）
      for (const ramp of this.ramps) {
        if (ramp.lowY >= currentPos.y + height - 0.05) continue;
        const closestX = clamp(nx, ramp.minX, ramp.maxX);
        const closestZ = clamp(nz, ramp.minZ, ramp.maxZ);
        const dx = nx - closestX;
        const dz = nz - closestZ;
        if (dx * dx + dz * dz >= radius * radius) continue;

        const surfaceY = this.getRampSurfaceY(ramp, closestZ);
        if (surfaceY > currentPos.y + stepHeight) {
          const pushed = this.pushCircleOutOfRect(
            nx,
            nz,
            radius,
            ramp.minX,
            ramp.maxX,
            ramp.minZ,
            ramp.maxZ
          );
          if (pushed) {
            nx = pushed.x;
            nz = pushed.z;
          }
        }
      }
    }

    // 2. 計算新水平位置下方的最高可站立地板高度
    const footRadius = radius * 0.88;
    let floorY = 0;

    for (const box of this.boxes) {
      if (!box.blocksMovement) continue;
      if (box.max.y > currentPos.y + stepHeight) continue;
      if (this.circleOverlapsRect(nx, nz, footRadius, box.min.x, box.max.x, box.min.z, box.max.z)) {
        if (box.max.y > floorY) {
          floorY = box.max.y;
        }
      }
    }

    for (const ramp of this.ramps) {
      if (this.circleOverlapsRect(nx, nz, footRadius, ramp.minX, ramp.maxX, ramp.minZ, ramp.maxZ)) {
        const sampleZ = clamp(nz, ramp.minZ, ramp.maxZ);
        const rampY = this.getRampSurfaceY(ramp, sampleZ);
        if (rampY <= currentPos.y + stepHeight && rampY > floorY) {
          floorY = rampY;
        }
      }
    }

    // 3. 天花板碰撞（跳躍時頂到上方盒體）
    if (vy > 0) {
      for (const box of this.boxes) {
        if (!box.blocksMovement) continue;
        if (box.min.y < currentPos.y + height - 0.1) continue;
        if (this.circleOverlapsRect(nx, nz, footRadius, box.min.x, box.max.x, box.min.z, box.max.z)) {
          if (ny + height > box.min.y) {
            ny = box.min.y - height;
            vy = 0;
          }
        }
      }
    }

    // 4. 著地判定與下坡貼地（避免走下斜坡時浮空抖動）
    let grounded = false;
    if (ny <= floorY) {
      ny = floorY;
      if (vy < 0) vy = 0;
      grounded = true;
    } else if (wasGrounded && vy <= 0 && ny - floorY <= 0.45) {
      ny = floorY;
      vy = 0;
      grounded = true;
    }

    return {
      position: { x: nx, y: ny, z: nz },
      velocity: { x: vx, y: vy, z: vz },
      grounded,
      onHighGround: grounded && ny >= this.highGroundY - 0.15,
    };
  }

  /**
   * 射線檢測：對地面、所有靜態盒體與斜坡三角面求最近交點
   * 階段 1 供第三人稱鏡頭防穿牆使用，階段 2 可直接複用於射擊彈道。
   */
  public raycast(
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
    options: RaycastOptions = {}
  ): RaycastHit | null {
    const filter = options.filter ?? 'all';
    let bestDist = maxDistance;
    let bestId: string | null = null;

    // 1. 地面 y = 0 平面（防止鏡頭鑽入地底）
    if (direction.y < -1e-6 && origin.y > 0) {
      const tGround = -origin.y / direction.y;
      if (tGround > 0 && tGround < bestDist) {
        bestDist = tGround;
        bestId = 'ground-plane';
      }
    }

    // 2. 所有靜態 AABB 盒體
    for (const box of this.boxes) {
      if (filter === 'camera' && !box.blocksCamera) continue;
      if (filter === 'movement' && !box.blocksMovement) continue;
      const t = this.rayIntersectAABB(origin, direction, box.min, box.max, bestDist);
      if (t !== null && t < bestDist) {
        bestDist = t;
        bestId = box.id;
      }
    }

    // 3. 斜坡三角網格（AI 避障探測設 ignoreRamps = true，避免把可走斜坡誤判成實體牆！）
    if (!options.ignoreRamps) {
      for (const tri of this.rampTriangles) {
        const t = this.rayIntersectTriangle(origin, direction, tri.a, tri.b, tri.c, bestDist);
        if (t !== null && t < bestDist) {
          bestDist = t;
          bestId = tri.colliderId;
        }
      }
    }

    if (bestId === null) return null;
    return {
      distance: bestDist,
      point: {
        x: origin.x + direction.x * bestDist,
        y: origin.y + direction.y * bestDist,
        z: origin.z + direction.z * bestDist,
      },
      colliderId: bestId,
    };
  }

  /**
   * 視線遮蔽檢測（Line of Sight）：判斷兩點之間是否被高牆（野區岩壁／邊界牆／掩體牆）阻擋。
   * 用於：AI 不穿牆開火、小兵不隔牆拉怪卡牆、以及敵我血條不透視穿牆顯示！
   */
  public hasLineOfSight(from: Vec3, to: Vec3): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.8) return true;

    const dir: Vec3 = { x: dx / dist, y: dy / dist, z: dz / dist };
    const checkDist = Math.max(0.1, dist - 0.6);

    for (const box of this.boxes) {
      if (!box.blocksCamera) continue;
      const isTallCrate = box.kind === 'crate' && box.max.y >= 2.1;
      if (
        !isTallCrate &&
        box.kind !== 'jungle_wall' &&
        box.kind !== 'boundary' &&
        box.kind !== 'cover' &&
        box.kind !== 'tunnel_roof'
      ) {
        continue;
      }
      const t = this.rayIntersectAABB(from, dir, box.min, box.max, checkDist);
      if (t !== null && t < checkDist) {
        return false;
      }
    }
    return true;
  }

  private circleOverlapsRect(
    cx: number,
    cz: number,
    radius: number,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ): boolean {
    const closestX = clamp(cx, minX, maxX);
    const closestZ = clamp(cz, minZ, maxZ);
    const dx = cx - closestX;
    const dz = cz - closestZ;
    return dx * dx + dz * dz < radius * radius;
  }

  private pushCircleOutOfRect(
    cx: number,
    cz: number,
    radius: number,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number
  ): { x: number; z: number } | null {
    const closestX = clamp(cx, minX, maxX);
    const closestZ = clamp(cz, minZ, maxZ);
    const dx = cx - closestX;
    const dz = cz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq >= radius * radius) return null;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const overlap = radius - dist;
      return {
        x: cx + (dx / dist) * overlap,
        z: cz + (dz / dist) * overlap,
      };
    }

    // 圓心已落在矩形內部：選擇最近邊推出
    const penLeft = cx - minX + radius;
    const penRight = maxX - cx + radius;
    const penTop = cz - minZ + radius;
    const penBottom = maxZ - cz + radius;
    const minPen = Math.min(penLeft, penRight, penTop, penBottom);

    if (minPen === penLeft) return { x: minX - radius, z: cz };
    if (minPen === penRight) return { x: maxX + radius, z: cz };
    if (minPen === penTop) return { x: cx, z: minZ - radius };
    return { x: cx, z: maxZ + radius };
  }

  private rayIntersectAABB(
    origin: Vec3,
    dir: Vec3,
    min: Vec3,
    max: Vec3,
    maxDist: number
  ): number | null {
    let tMin = 0;
    let tMax = maxDist;

    const axes: Array<['x' | 'y' | 'z']> = [['x'], ['y'], ['z']];
    for (const [axis] of axes) {
      const o = origin[axis];
      const d = dir[axis];
      const bMin = min[axis];
      const bMax = max[axis];

      if (Math.abs(d) < 1e-8) {
        if (o < bMin || o > bMax) return null;
      } else {
        let t1 = (bMin - o) / d;
        let t2 = (bMax - o) / d;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) return null;
      }
    }

    return tMin > 0 ? tMin : null;
  }

  /**
   * Möller–Trumbore 射線與三角形求交
   */
  private rayIntersectTriangle(
    origin: Vec3,
    dir: Vec3,
    a: Vec3,
    b: Vec3,
    c: Vec3,
    maxDist: number
  ): number | null {
    const eps = 1e-6;
    const e1 = subVec3(b, a);
    const e2 = subVec3(c, a);
    const h = crossVec3(dir, e2);
    const det = dotVec3(e1, h);
    if (Math.abs(det) < eps) return null;

    const invDet = 1 / det;
    const s = subVec3(origin, a);
    const u = invDet * dotVec3(s, h);
    if (u < 0 || u > 1) return null;

    const q = crossVec3(s, e1);
    const v = invDet * dotVec3(dir, q);
    if (v < 0 || u + v > 1) return null;

    const t = invDet * dotVec3(e2, q);
    if (t > eps && t < maxDist) return t;
    return null;
  }

  private buildRampTriangles(ramps: RampCollider[]): Triangle[] {
    const tris: Triangle[] = [];
    for (const r of ramps) {
      const lowZ = r.highEnd === 'minZ' ? r.maxZ : r.minZ;
      const highZ = r.highEnd === 'minZ' ? r.minZ : r.maxZ;

      const l0: Vec3 = { x: r.minX, y: r.lowY, z: lowZ };
      const r0: Vec3 = { x: r.maxX, y: r.lowY, z: lowZ };
      const l1Top: Vec3 = { x: r.minX, y: r.highY, z: highZ };
      const r1Top: Vec3 = { x: r.maxX, y: r.highY, z: highZ };
      const l1Bot: Vec3 = { x: r.minX, y: r.lowY, z: highZ };
      const r1Bot: Vec3 = { x: r.maxX, y: r.lowY, z: highZ };

      // 斜面頂部（2 個三角形）
      tris.push(
        { a: l0, b: r0, c: r1Top, colliderId: r.id },
        { a: l0, b: r1Top, c: l1Top, colliderId: r.id }
      );
      // 左右兩側直角三角形牆面
      tris.push(
        { a: l0, b: l1Top, c: l1Bot, colliderId: r.id },
        { a: r0, b: r1Bot, c: r1Top, colliderId: r.id }
      );
      // 高端背面（2 個三角形）
      tris.push(
        { a: l1Bot, b: l1Top, c: r1Top, colliderId: r.id },
        { a: l1Bot, b: r1Top, c: r1Bot, colliderId: r.id }
      );
    }
    return tris;
  }
}

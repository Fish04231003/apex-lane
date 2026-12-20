import { Hero } from '../../entities/Hero';
import { LaneSystem } from '../LaneSystem';
import { ArenaDefinition, LaneId } from '../map/ArenaData';
import { CollisionWorld } from '../physics/CollisionWorld';
import { createEmptyCommand, UnitCommand } from '../types/Command';
import { CombatTarget } from '../types/HeroTypes';
import { normalizeVec3, subVec3, Team, Vec3 } from '../types/Team';

export interface AIHeroDecision {
  command: UnitCommand;
  aimRay: { origin: Vec3; direction: Vec3 };
}

export interface PayloadAIContext {
  cartPos: Vec3;
  aheadPos: Vec3;
  attackerTeam: Team;
}

/**
 * 五職業專屬 AI 狀態機控制器（直接輸出標準 UnitCommand，與玩家共用 100% 同一套英雄管線！）
 * - 鐵壁（坦克）：站前排、遇火力舉盾擋彈、貼身重鎚橫掃＋衝鋒／裂地控場
 * - 鷹眼（射手）：保持 15~22 單位拉打輸出、被貼臉翻滾後撤
 * - 星語（法師）：保持中距離丟追蹤法球、按住／釋放範圍技能清兵控場
 * - 影刃（刺客）：優先切敵方後排脆皮、開幽影潛行加速＋暗影突襲爆發
 * - 晨光（戰鬥奶媽）：跟隊支援、自動補血殘血隊友並施放聖域／黎明大補
 * - 全職業共通：殘血 (<30%) 自動撤退回溫泉補血；無己方小兵進敵塔時不送塔
 */
export class HeroAIController {
  public readonly hero: Hero;
  public lane: LaneId;
  private waypoints: Vec3[];
  private waypointIndex = 0;
  private retreating = false;
  private strafeDir = 1;
  private strafeTimer = 1.2;
  private castHoldTimer = 0;
  private holdingSkill: 'none' | 'secondary' | 'q' | 'e' = 'none';
  private wasAlive = true;
  private stuckTimer = 0;
  private progressSampleTimer = 0;
  private escapeTimer = 0;
  private escapeYaw = 0;
  private avoidTurnDir = 1;
  private avoidCommitTimer = 0;
  private consecutiveStucks = 0;
  private lastPos: Vec3;
  // 擬人化準心微晃（避免人機普攻 100% 鎖頭／雷射精準，手感更像真人對手！）
  private aimSwayTimer = 0;
  private aimErrorYaw = 0;
  private aimErrorPitch = 0;

  constructor(hero: Hero, lane: LaneId, arena: ArenaDefinition) {
    this.hero = hero;
    this.lane = lane;
    const base = arena.laneWaypoints[lane];
    this.waypoints = hero.team === 'blue' ? [...base] : [...base].reverse();
    this.lastPos = { ...hero.position };
  }

  public reset(): void {
    this.waypointIndex = 0;
    this.retreating = false;
    this.holdingSkill = 'none';
    this.castHoldTimer = 0;
    this.wasAlive = true;
    this.stuckTimer = 0;
    this.progressSampleTimer = 0;
    this.escapeTimer = 0;
    this.avoidCommitTimer = 0;
    this.consecutiveStucks = 0;
    this.lastPos = { ...this.hero.position };
  }

  public computeDecision(
    dt: number,
    arena: ArenaDefinition,
    world: CollisionWorld,
    laneSystem: LaneSystem,
    allHeroes: Hero[],
    healthPackTimers?: Map<string, number>,
    payloadCtx?: PayloadAIContext
  ): AIHeroDecision {
    const cmd = createEmptyCommand();
    const eyeOrigin: Vec3 = {
      x: this.hero.position.x,
      y: this.hero.position.y + 1.6,
      z: this.hero.position.z,
    };

    if (!this.hero.alive) {
      this.wasAlive = false;
      return {
        command: cmd,
        aimRay: { origin: eyeOrigin, direction: { x: 0, y: 0, z: -1 } },
      };
    }

    // 剛於溫泉復活時重置路線進度，避免直衝卡在主堡後面！
    if (!this.wasAlive) {
      this.wasAlive = true;
      this.waypointIndex = 0;
      this.retreating = false;
      this.stuckTimer = 0;
      this.progressSampleTimer = 0;
      this.escapeTimer = 0;
      this.avoidCommitTimer = 0;
      this.consecutiveStucks = 0;
      this.lastPos = { ...this.hero.position };
    }

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = 1.1 + Math.random() * 1.2;
      this.strafeDir *= -1;
    }

    this.aimSwayTimer -= dt;
    if (this.aimSwayTimer <= 0) {
      this.aimSwayTimer = 0.28 + Math.random() * 0.28;
      // 柔和的擬人化瞄準誤差（約 ±4.2° 水平、±2.0° 垂直）
      this.aimErrorYaw = (Math.random() - 0.5) * 0.145;
      this.aimErrorPitch = (Math.random() - 0.5) * 0.068;
    }

    // 1. 殘血回撤機制（殲滅模式溫泉不補血，改為積極搶場上醫療包；推塔／團隊戰鬥 HP < 30% 回基地溫泉）
    const hpRatio = this.hero.hp / this.hero.maxHp;
    if (arena.mode !== 'elimination') {
      if (hpRatio < 0.3) this.retreating = true;
      else if (hpRatio > 0.85 && this.retreating) {
        this.retreating = false;
        this.waypointIndex = 0;
      }
    } else {
      this.retreating = false;
    }

    const myFountain = arena.fountains.find((f) => f.team === this.hero.team)!;

    // 1b. 團隊戰鬥／殲滅／推進模式殘血 (<52%) 時優先搶最近可用戰地醫療包！
    if (
      (arena.mode === 'team_deathmatch' || arena.mode === 'elimination' || arena.mode === 'payload_escort') &&
      hpRatio < 0.52 &&
      healthPackTimers &&
      arena.healthPacks.length > 0
    ) {
      let nearestPack: Vec3 | null = null;
      let bestPackDist = 28;
      for (const pack of arena.healthPacks) {
        if ((healthPackTimers.get(pack.id) ?? 0) > 0) continue;
        const d = Math.hypot(
          pack.position.x - this.hero.position.x,
          pack.position.z - this.hero.position.z
        );
        if (d < bestPackDist) {
          bestPackDist = d;
          nearestPack = pack.position;
        }
      }
      if (nearestPack) {
        const navGoal = this.resolveRampGoal(nearestPack, arena);
        const toPack = this.aimAtPoint(eyeOrigin, navGoal);
        const steeredYaw = this.steerAroundWalls(dt, eyeOrigin, toPack.yaw, world);
        cmd.aimYaw = steeredYaw;
        cmd.aimPitch = 0;
        cmd.moveForward = 1;
        this.applyUnstickIfBlocked(dt, eyeOrigin, world, cmd, arena);
        return {
          command: cmd,
          aimRay: { origin: eyeOrigin, direction: toPack.dir },
        };
      }
    }

    if (this.retreating) {
      const steerPoint = this.computeAvoidedTarget(myFountain.position, arena, laneSystem);
      const toBase = this.aimAtPoint(eyeOrigin, steerPoint);
      const steeredYaw = this.steerAroundWalls(dt, eyeOrigin, toBase.yaw, world);
      cmd.aimYaw = steeredYaw;
      cmd.aimPitch = 0;
      const distBase = Math.hypot(
        myFountain.position.x - this.hero.position.x,
        myFountain.position.z - this.hero.position.z
      );
      if (distBase > myFountain.radius * 0.45) {
        cmd.moveForward = 1;
        this.applyUnstickIfBlocked(dt, eyeOrigin, world, cmd);
        if (this.hero.heroId === 'hawkeye' && this.hero.cdQ <= 0) cmd.skillQ = true;
        if (this.hero.heroId === 'shadowblade' && this.hero.cdQ <= 0) cmd.skillQ = true;
        if (this.hero.heroId === 'dawnlight' && this.hero.cdSecondary <= 0) cmd.secondary = true;
      }
      return {
        command: cmd,
        aimRay: { origin: eyeOrigin, direction: toBase.dir },
      };
    }

    // 2. 掃描戰場目標（敵方英雄、小兵、可攻防禦塔、可攻主堡，以及受傷隊友）
    const enemyHeroes = allHeroes.filter((h) => h.alive && h.team !== this.hero.team);
    const allyHeroes = allHeroes.filter(
      (h) => h.alive && h.team === this.hero.team && h.id !== this.hero.id
    );
    const enemyMinions = laneSystem.minions.filter((m) => m.alive && m.team !== this.hero.team);
    const enemyTowers = laneSystem.towers.filter((t) => t.alive && t.team !== this.hero.team);
    const enemyCore =
      (this.hero.team === 'blue' ? laneSystem.cores.red : laneSystem.cores.blue) ?? null;

    // 檢查是否靠近帶有護盾（無法攻擊）的敵方防禦塔：
    // 採「安全距離等待兵線（Standoff Zone）」策略，徹底根治在塔前來回跳針！
    let nearestShieldedTower: { pos: Vec3; range: number; dist: number } | null = null;
    for (const t of enemyTowers) {
      if (t.isShielded() || t.isProtected()) {
        const d = Math.hypot(
          t.position.x - this.hero.position.x,
          t.position.z - this.hero.position.z
        );
        if (d < t.attackRange + 9.0 && (!nearestShieldedTower || d < nearestShieldedTower.dist)) {
          nearestShieldedTower = { pos: t.position, range: t.attackRange, dist: d };
        }
      }
    }

    // 若已深入無兵敵塔警戒圈內：平滑退回安全線外
    if (nearestShieldedTower && nearestShieldedTower.dist < nearestShieldedTower.range + 2.2) {
      const away = this.aimAtPoint(eyeOrigin, {
        x: this.hero.position.x * 2 - nearestShieldedTower.pos.x,
        y: 0,
        z: this.hero.position.z * 2 - nearestShieldedTower.pos.z,
      });
      cmd.aimYaw = away.yaw;
      cmd.moveForward = 1;
      if (this.hero.heroId === 'ironwall' && this.hero.shieldHp > 120) {
        cmd.secondary = true;
      }
      return { command: cmd, aimRay: { origin: eyeOrigin, direction: away.dir } };
    }

    // 3. 純治療奶媽（晨光）永遠跟隨隊友並優先治療受傷友軍（已移除攻擊能力，絕不單走送頭！）
    if (this.hero.heroId === 'dawnlight') {
      let bestAlly: Hero | null = null;
      let lowestRatio = 1.05;
      for (const ally of allyHeroes) {
        const d = Math.hypot(
          ally.position.x - this.hero.position.x,
          ally.position.z - this.hero.position.z
        );
        if (d <= 36) {
          const ratio = ally.hp / ally.maxHp;
          if (ratio < lowestRatio) {
            lowestRatio = ratio;
            bestAlly = ally;
          }
        }
      }
      if (bestAlly) {
        const aim = this.aimAtTarget(eyeOrigin, bestAlly);
        const dist = Math.hypot(
          bestAlly.position.x - this.hero.position.x,
          bestAlly.position.z - this.hero.position.z
        );
        cmd.aimYaw = aim.yaw;
        cmd.aimPitch = aim.pitch;
        if (dist > 11) cmd.moveForward = 1;
        else if (dist < 5) cmd.moveForward = -0.4;
        else cmd.moveRight = this.strafeDir * 0.5;

        const canSeeAlly = world.hasLineOfSight(eyeOrigin, {
          x: bestAlly.position.x,
          y: bestAlly.position.y + 1.35,
          z: bestAlly.position.z,
        });
        if (canSeeAlly && dist <= 23) {
          cmd.primary = true;
          if (lowestRatio < 0.72 && this.hero.cdSecondary <= 0) cmd.secondary = true;
          if (lowestRatio < 0.65 && this.hero.cdE <= 0) cmd.skillE = true;
          if (lowestRatio < 0.78 && this.hero.cdQ <= 0) {
            this.holdingSkill = 'q';
            this.castHoldTimer = 0.18;
            cmd.skillQ = true;
          }
        }
        return { command: cmd, aimRay: { origin: eyeOrigin, direction: aim.dir } };
      }
    }

    // 4. 選擇最佳戰鬥目標（嚴格檢查視線 Line of Sight，絕不對著高牆開火打牆後敵人！）
    const target = this.pickCombatTarget(
      eyeOrigin,
      world,
      enemyHeroes,
      enemyMinions,
      enemyTowers,
      enemyCore
    );
    if (target) {
      const dist = Math.hypot(
        target.position.x - this.hero.position.x,
        target.position.z - this.hero.position.z
      );
      const aim = this.aimAtTarget(eyeOrigin, target, true);
      cmd.aimYaw = aim.yaw;
      cmd.aimPitch = aim.pitch;

      this.applyRoleCombatBehavior(dt, cmd, target, dist, enemyHeroes);
      // 戰鬥中橫移／後退防貼牆：若側移方向 2.2m 內有牆立刻反轉橫移，不貼牆摩擦！
      if (Math.abs(cmd.moveRight) > 0.1) {
        const rx = Math.cos(cmd.aimYaw) * Math.sign(cmd.moveRight);
        const rz = -Math.sin(cmd.aimYaw) * Math.sign(cmd.moveRight);
        const sideWall = world.raycast(
          { x: this.hero.position.x, y: this.hero.position.y + 1.0, z: this.hero.position.z },
          { x: rx, y: 0, z: rz },
          2.2,
          { filter: 'movement' }
        );
        if (sideWall) {
          this.strafeDir *= -1;
          cmd.moveRight = -cmd.moveRight;
        }
      }
      if (cmd.moveForward < -0.1) {
        const bx = Math.sin(cmd.aimYaw);
        const bz = Math.cos(cmd.aimYaw);
        const backWall = world.raycast(
          { x: this.hero.position.x, y: this.hero.position.y + 1.0, z: this.hero.position.z },
          { x: bx, y: 0, z: bz },
          2.2,
          { filter: 'movement' }
        );
        if (backWall) {
          cmd.moveForward = 0;
        }
      }
      // 若目標站在有護盾的敵塔後面，阻止 AI 追進無兵敵塔送頭
      if (nearestShieldedTower && cmd.moveForward > 0) {
        const fx = -Math.sin(cmd.aimYaw);
        const fz = -Math.cos(cmd.aimYaw);
        const toTx = nearestShieldedTower.pos.x - this.hero.position.x;
        const toTz = nearestShieldedTower.pos.z - this.hero.position.z;
        if (fx * toTx + fz * toTz > 0 && nearestShieldedTower.dist < nearestShieldedTower.range + 4.5) {
          cmd.moveForward = 0;
        }
      }
      return { command: cmd, aimRay: { origin: eyeOrigin, direction: aim.dir } };
    }

    // 若前方就是有護盾的敵方防禦塔且沒有其他目標：穩穩停在塔圈外等己方小兵進塔破盾（絕不來回跳針！）
    if (nearestShieldedTower) {
      const faceTower = this.aimAtPoint(eyeOrigin, nearestShieldedTower.pos);
      cmd.aimYaw = faceTower.yaw;
      cmd.aimPitch = 0;
      cmd.moveForward = 0;
      cmd.moveRight = this.strafeDir * 0.25;
      if (this.hero.heroId === 'ironwall' && this.hero.shieldHp > 260) {
        cmd.secondary = true;
      }
      return { command: cmd, aimRay: { origin: eyeOrigin, direction: faceTower.dir } };
    }

    // 4b. 護送推進模式專屬目標導航：主動走斜坡上下高架橋，絕不卡在高台牆腳！
    if (arena.mode === 'payload_escort' && payloadCtx) {
      const isAttacker = this.hero.team === payloadCtx.attackerTeam;
      const rawGoal = isAttacker ? payloadCtx.cartPos : payloadCtx.aheadPos;
      const distGoal = Math.hypot(rawGoal.x - this.hero.position.x, rawGoal.z - this.hero.position.z);
      const navGoal = this.resolveRampGoal(rawGoal, arena);
      const aimGoal = this.aimAtPoint(eyeOrigin, navGoal);
      const steeredYaw = this.steerAroundWalls(dt, eyeOrigin, aimGoal.yaw, world);
      cmd.aimYaw = steeredYaw;
      cmd.aimPitch = 0;
      const needClimb = rawGoal.y - this.hero.position.y > 1.1;
      if (needClimb || distGoal > (isAttacker ? 3.8 : 4.6)) {
        cmd.moveForward = 1;
        this.applyUnstickIfBlocked(dt, eyeOrigin, world, cmd, arena);
      } else {
        // 已站在運載車圈內：繞車靈活巡邏待命！
        cmd.moveRight = this.strafeDir * 0.5;
      }
      return { command: cmd, aimRay: { origin: eyeOrigin, direction: aimGoal.dir } };
    }

    // 5. 無近距目標：沿指定路線推進（團隊戰鬥／殲滅模式抵達終點自動換路巡邏！）
    const isSkirmish = arena.mode === 'team_deathmatch' || arena.mode === 'elimination';
    let wp = this.waypoints[this.waypointIndex];
    if (wp) {
      const dWp = Math.hypot(wp.x - this.hero.position.x, wp.z - this.hero.position.z);
      const arriveDist = isSkirmish ? 6.0 : 9.5;
      if (dWp < arriveDist) {
        if (this.waypointIndex < this.waypoints.length - 1) {
          this.waypointIndex += 1;
          wp = this.waypoints[this.waypointIndex];
        } else if (isSkirmish) {
          const routes: LaneId[] = ['top', 'mid', 'bot'];
          const nextLane = routes[Math.floor(Math.random() * routes.length)];
          this.lane = nextLane;
          const base = arena.laneWaypoints[nextLane];
          this.waypoints = Math.random() < 0.5 ? [...base] : [...base].reverse();
          this.waypointIndex = 0;
          wp = this.waypoints[0];
        }
      }
    }
    const rawTarget = wp ?? enemyCore?.position ?? { x: 0, y: 0, z: 0 };
    const rampAwareTarget = this.resolveRampGoal(rawTarget, arena);
    const moveTarget = this.computeAvoidedTarget(rampAwareTarget, arena, laneSystem);
    const moveAim = this.aimAtPoint(eyeOrigin, moveTarget);
    const steeredYaw = this.steerAroundWalls(dt, eyeOrigin, moveAim.yaw, world);
    cmd.aimYaw = steeredYaw;
    cmd.aimPitch = 0;
    cmd.moveForward = 1;
    this.applyUnstickIfBlocked(dt, eyeOrigin, world, cmd, arena);

    return { command: cmd, aimRay: { origin: eyeOrigin, direction: moveAim.dir } };
  }

  /**
   * 智慧斜坡尋路：
   * 若目標位在高台（比自己高 1.0m 以上）且場地有斜坡，自動先導向最近斜坡的「坡底入口中心」，
   * 進入坡道寬度走廊後再筆直沿中線衝上坡頂出口，徹底根治 5 隻人機擠在高台牆角下不去的毛病！
   */
  private resolveRampGoal(goal: Vec3, arena: ArenaDefinition): Vec3 {
    if (arena.ramps.length === 0) return goal;
    const myY = this.hero.position.y;
    if (goal.y - myY <= 1.0) return goal;

    const px = this.hero.position.x;
    const pz = this.hero.position.z;

    let bestRamp = null as ArenaDefinition['ramps'][number] | null;
    let bestScore = Infinity;

    for (const r of arena.ramps) {
      if (r.highY < goal.y - 0.8 || r.lowY > myY + 0.9) continue;
      const cx = (r.minX + r.maxX) * 0.5;
      const lowZ = r.highEnd === 'minZ' ? r.maxZ + 2.2 : r.minZ - 2.2;
      const highZ = r.highEnd === 'minZ' ? r.minZ - 2.2 : r.maxZ + 2.2;
      const distToEntry = Math.hypot(cx - px, lowZ - pz);
      const distExitToGoal = Math.hypot(goal.x - cx, goal.z - highZ);
      const score = distToEntry + distExitToGoal * 0.65;
      if (score < bestScore) {
        bestScore = score;
        bestRamp = r;
      }
    }

    if (!bestRamp) return goal;

    const cx = (bestRamp.minX + bestRamp.maxX) * 0.5;
    const lowZ = bestRamp.highEnd === 'minZ' ? bestRamp.maxZ + 2.4 : bestRamp.minZ - 2.4;
    const highZ = bestRamp.highEnd === 'minZ' ? bestRamp.minZ - 2.4 : bestRamp.maxZ + 2.4;

    // 判斷是否已對準斜坡的 X 軸寬度走廊（並位於坡底或坡道內）
    const marginX = Math.min(1.6, (bestRamp.maxX - bestRamp.minX) * 0.25);
    const inCorridorX = px >= bestRamp.minX + marginX && px <= bestRamp.maxX - marginX;
    const onApproachingSide =
      bestRamp.highEnd === 'minZ'
        ? pz >= bestRamp.minZ && pz <= bestRamp.maxZ + 5.5
        : pz <= bestRamp.maxZ && pz >= bestRamp.minZ - 5.5;

    if (inCorridorX && onApproachingSide) {
      // 已經進到斜坡正門口或正在爬坡：直接往坡頂出口中心衝！
      return { x: cx, y: bestRamp.highY, z: highZ };
    }
    // 還沒對準斜坡門口：先走到坡底入口正中央！
    return { x: cx, y: bestRamp.lowY, z: lowZ };
  }

  /**
   * 繞過主堡與防禦塔實體的導航修正（確保從溫泉出門或推進經過己方塔時順暢滑過不卡死）
   */
  private computeAvoidedTarget(
    dest: Vec3,
    arena: ArenaDefinition,
    laneSystem: LaneSystem
  ): Vec3 {
    const px = this.hero.position.x;
    const pz = this.hero.position.z;
    const dx = dest.x - px;
    const dz = dest.z - pz;
    const distToDest = Math.hypot(dx, dz);
    if (distToDest < 1) return dest;

    let steerX = dx / distToDest;
    let steerZ = dz / distToDest;

    const obstacles: Array<{ x: number; z: number; r: number }> = [
      ...arena.cores.map((c) => ({ x: c.position.x, z: c.position.z, r: c.radius + 2.8 })),
      ...laneSystem.towers
        .filter((t) => t.alive)
        .map((t) => ({ x: t.position.x, z: t.position.z, r: t.radius + 2.6 })),
    ];

    for (const ob of obstacles) {
      const ox = px - ob.x;
      const oz = pz - ob.z;
      const d = Math.hypot(ox, oz);
      if (d < ob.r + 3.0 && d > 1e-4) {
        const nx = ox / d;
        const nz = oz / d;
        const weight = ((ob.r + 3.0 - d) / (ob.r + 3.0)) * 2.4;
        // 推離＋穩定側繞（保證永遠往同一側順利繞出主堡／防禦塔）
        steerX += (nx - nz * 1.15) * weight;
        steerZ += (nz + nx * 1.15) * weight;
      }
    }

    const len = Math.max(0.01, Math.hypot(steerX, steerZ));
    return {
      x: px + (steerX / len) * 14,
      y: 0,
      z: pz + (steerZ / len) * 14,
    };
  }

  /**
   * 5 射線前方探測避障（Whisker Raycasting）：
   * 還沒撞到牆前就提前偵測左右哪邊比較寬敞並平滑轉向，同時鎖定轉向方向 1.8s 徹底杜絕貼牆左右反覆來回走！
   */
  private steerAroundWalls(
    dt: number,
    eyeOrigin: Vec3,
    desiredYaw: number,
    world: CollisionWorld
  ): number {
    if (this.avoidCommitTimer > 0) {
      this.avoidCommitTimer = Math.max(0, this.avoidCommitTimer - dt);
    }

    const origin: Vec3 = { x: eyeOrigin.x, y: this.hero.position.y + 1.0, z: eyeOrigin.z };
    const probeDist = 6.2;
    const castDist = (yaw: number, maxD = probeDist): number => {
      const hit = world.raycast(
        origin,
        { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) },
        maxD,
        { filter: 'movement', ignoreRamps: true }
      );
      return hit ? hit.distance : maxD;
    };

    const centerClear = castDist(desiredYaw, probeDist);
    if (centerClear >= probeDist - 0.3) {
      return desiredYaw;
    }

    // 前方有牆！探測左右兩側開放空間（+yaw 為往左轉，-yaw 為往右轉）
    const leftScore = castDist(desiredYaw + 0.45, 9.5) + castDist(desiredYaw + 0.95, 11.0);
    const rightScore = castDist(desiredYaw - 0.45, 9.5) + castDist(desiredYaw - 0.95, 11.0);

    if (this.avoidCommitTimer <= 0) {
      this.avoidTurnDir = leftScore >= rightScore ? 1 : -1;
      this.avoidCommitTimer = 1.8;
    }

    // 離牆越近轉彎角度越大，直到順利繞過牆角！
    const urgency = 1 - Math.min(1, centerClear / probeDist);
    const turnAngle = (0.55 + urgency * 0.95) * this.avoidTurnDir;
    return desiredYaw + turnAngle;
  }

  /**
   * 智慧脫困系統（取代舊版固定 0.75s 左右反覆切方向的邏輯）：
   * - 每 0.85 秒檢查「真實淨位移」，即使 AI 貼著牆滑動也會被抓出！
   * - 往左右 90° 長距離探測找「通道／牆壁盡頭」，鎖定單一方向穩定走 1.65s 繞出牆面，絕不左右跳針！
   * - 若連續兩次被牆阻隔，直接切換至最近的可視路線點！
   */
  private applyUnstickIfBlocked(
    dt: number,
    eyeOrigin: Vec3,
    world: CollisionWorld,
    cmd: UnitCommand,
    arena?: ArenaDefinition
  ): void {
    // 正在執行「單向沿牆脫困」中：鎖定方向持續前進，絕不半路反轉！
    if (this.escapeTimer > 0) {
      this.escapeTimer -= dt;
      cmd.aimYaw = this.escapeYaw;
      cmd.moveForward = 1;
      cmd.moveRight = 0;
      return;
    }

    this.progressSampleTimer += dt;
    if (this.progressSampleTimer < 0.85) return;

    const netMoved = Math.hypot(
      this.hero.position.x - this.lastPos.x,
      this.hero.position.z - this.lastPos.z
    );
    this.progressSampleTimer = 0;
    this.lastPos.x = this.hero.position.x;
    this.lastPos.z = this.hero.position.z;

    if (netMoved < 1.35) {
      this.stuckTimer += 0.85;
      if (this.stuckTimer >= 0.85) {
        this.stuckTimer = 0;
        this.consecutiveStucks += 1;

        const origin: Vec3 = { x: eyeOrigin.x, y: this.hero.position.y + 1.0, z: eyeOrigin.z };
        const castOpen = (yaw: number): number => {
          const hit = world.raycast(
            origin,
            { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) },
            22,
            { filter: 'movement', ignoreRamps: true }
          );
          return hit ? hit.distance : 22;
        };

        // 掃描候選脫困角度（若靠近地圖左右邊緣，額外加入朝向中央的安全脫離方向！）
        const candidates = [
          cmd.aimYaw + Math.PI * 0.42,
          cmd.aimYaw - Math.PI * 0.42,
          cmd.aimYaw + Math.PI * 0.65,
          cmd.aimYaw - Math.PI * 0.65,
          cmd.aimYaw + Math.PI * 0.88,
          cmd.aimYaw - Math.PI * 0.88,
        ];
        if (arena && Math.abs(this.hero.position.x) > arena.width * 0.34) {
          candidates.push(Math.atan2(this.hero.position.x, this.hero.position.z));
        }
        let bestYaw = candidates[0];
        let bestDist = -1;
        for (const cy of candidates) {
          const d = castOpen(cy);
          if (d > bestDist) {
            bestDist = d;
            bestYaw = cy;
          }
        }

        this.escapeYaw = bestYaw;
        this.escapeTimer = 1.65;
        cmd.aimYaw = bestYaw;
        cmd.moveForward = 1;
        cmd.moveRight = 0;

        // 若連續兩次卡在該點，直接前進到下一個路點或換一條巡邏路，徹底擺脫死角！
        if (this.consecutiveStucks >= 2) {
          this.consecutiveStucks = 0;
          if (this.waypointIndex < this.waypoints.length - 1) {
            this.waypointIndex += 1;
          } else if (arena && (arena.mode === 'team_deathmatch' || arena.mode === 'elimination')) {
            const routes: LaneId[] = ['top', 'mid', 'bot'];
            const nextLane = routes[(routes.indexOf(this.lane) + 1) % routes.length];
            this.lane = nextLane;
            this.waypoints = [...arena.laneWaypoints[nextLane]];
            this.waypointIndex = 0;
          }
        }
      }
    } else {
      this.stuckTimer = 0;
      this.consecutiveStucks = 0;
    }
  }

  private applyRoleCombatBehavior(
    dt: number,
    cmd: UnitCommand,
    target: CombatTarget,
    dist: number,
    enemyHeroes: Hero[]
  ): void {
    const id = this.hero.heroId;

    if (id === 'ironwall') {
      // 坦克：中距離開盾推進保護隊友，近身揮重鎚＋衝鋒＋大招控場
      if (dist > 4.6) {
        cmd.moveForward = 1;
        if (dist <= 18 && this.hero.shieldHp > 180 && this.hero.shieldBrokenTimer <= 0) {
          cmd.secondary = true;
        }
        if (dist <= 13 && dist >= 6 && target.targetKind === 'hero' && this.hero.cdQ <= 0) {
          cmd.secondary = false;
          cmd.skillQ = true;
        }
      } else {
        cmd.moveForward = dist > 2.6 ? 0.6 : 0;
        cmd.moveRight = this.strafeDir * 0.45;
        cmd.primary = true;
        if (target.targetKind === 'hero' && this.hero.cdE <= 0) {
          cmd.skillE = true;
        }
      }
    } else if (id === 'hawkeye') {
      // 鷹眼（6 發左輪）：中距離精準點射，近距離右鍵快槍清空彈匣，適當距離站定開 E 死眼鎖定
      if (this.hero.deadeyeTimer > 0) return;
      if (dist < 9.5) {
        cmd.moveForward = -1;
        cmd.moveRight = this.strafeDir * 0.8;
        if (this.hero.cdQ <= 0) cmd.skillQ = true;
        else if (this.hero.ammo >= 3) cmd.secondary = true;
      } else if (dist > 22) {
        cmd.moveForward = 1;
      } else {
        cmd.moveRight = this.strafeDir * 0.65;
      }
      if (dist <= 30) {
        if (target.targetKind === 'hero' && dist >= 10 && dist <= 26 && this.hero.cdE <= 0 && this.hero.hp / this.hero.maxHp > 0.55) {
          cmd.skillE = true;
        } else {
          cmd.primary = true;
        }
      }
    } else if (id === 'starwhisper') {
      // 法師：中距離丟追蹤法球＋按住 0.25s 預覽後放開星界爆破／寒霜力場／星隕風暴
      if (dist < 10) cmd.moveForward = -0.8;
      else if (dist > 20) cmd.moveForward = 1;
      else cmd.moveRight = this.strafeDir * 0.6;

      if (this.holdingSkill !== 'none') {
        this.castHoldTimer -= dt;
        if (this.castHoldTimer > 0) {
          if (this.holdingSkill === 'secondary') cmd.secondary = true;
          if (this.holdingSkill === 'q') cmd.skillQ = true;
          if (this.holdingSkill === 'e') cmd.skillE = true;
        } else {
          this.holdingSkill = 'none';
        }
        return;
      }

      if (dist <= 22) {
        cmd.primary = true;
        if (target.targetKind === 'hero' && this.hero.cdE <= 0) {
          this.holdingSkill = 'e';
          this.castHoldTimer = 0.22;
          cmd.skillE = true;
        } else if (this.hero.cdSecondary <= 0) {
          this.holdingSkill = 'secondary';
          this.castHoldTimer = 0.2;
          cmd.secondary = true;
        } else if (this.hero.cdQ <= 0) {
          this.holdingSkill = 'q';
          this.castHoldTimer = 0.2;
          cmd.skillQ = true;
        }
      }
    } else if (id === 'shadowblade') {
      // 刺客：切入前先放 E 影分身保底，潛行加速接近＋暗影突襲雙刃爆發
      if (target.targetKind === 'hero' && dist <= 13 && this.hero.cdE <= 0 && this.hero.shadowCloneTimer <= 0) {
        cmd.skillE = true;
      }
      if (dist > 3.6) {
        cmd.moveForward = 1;
        cmd.moveRight = this.strafeDir * 0.35;
        if (dist <= 20 && dist >= 9 && target.targetKind === 'hero' && this.hero.cdQ <= 0) {
          cmd.skillQ = true;
        }
        if (dist <= 10.5 && dist >= 4.2 && this.hero.cdSecondary <= 0) {
          cmd.secondary = true;
        }
      } else {
        cmd.moveForward = 0.4;
        cmd.moveRight = this.strafeDir * 0.85;
        cmd.primary = true;
      }
    } else if (id === 'dawnlight') {
      // 純治療奶媽不主動攻擊敵人，遇到敵人拉開安全距離
      if (dist < 14) cmd.moveForward = -1;
      cmd.moveRight = this.strafeDir * 0.6;
      if (this.hero.hp / this.hero.maxHp < 0.7 && this.hero.cdSecondary <= 0) {
        cmd.secondary = true;
      }
    } else if (id === 'blaze') {
      // 赤焰（爆破霰彈＋燃燒彈＋後躍手榴彈＋單發火箭筒）
      if (this.hero.blazeRocketMode) {
        if (dist <= 30 && dist >= 7) {
          cmd.primary = true;
        } else if (dist < 7) {
          cmd.moveForward = -1;
        }
        return;
      }
      if (dist > 12) {
        cmd.moveForward = 1;
      } else if (dist < 5.0) {
        cmd.moveForward = -0.8;
        cmd.moveRight = this.strafeDir * 0.8;
        if (this.hero.cdQ <= 0) cmd.skillQ = true;
      } else {
        cmd.moveRight = this.strafeDir * 0.75;
      }
      if (dist <= 22 && this.hero.cdSecondary <= 0) cmd.secondary = true;
      if (dist <= 17) {
        cmd.primary = true;
        if (target.targetKind === 'hero' && dist >= 9 && dist <= 22 && this.hero.cdE <= 0) {
          cmd.skillE = true;
        }
      }
    } else if (id === 'titan') {
      // 泰坦（近戰重拳＋巨石投擲暈眩＋石頭牆壁＋蓄力大地重擊）
      if (this.hero.titanSlamChargeTimer > 0) return;
      if (dist > 4.2) {
        cmd.moveForward = 1;
        if (dist <= 22 && dist >= 6 && this.hero.cdSecondary <= 0) cmd.secondary = true;
        if (dist <= 10 && this.hero.hp / this.hero.maxHp < 0.55 && this.hero.cdQ <= 0) cmd.skillQ = true;
      } else {
        cmd.moveForward = dist > 2.4 ? 0.5 : 0;
        cmd.moveRight = this.strafeDir * 0.45;
        cmd.primary = true;
      }
      const nearbyEnemies = enemyHeroes.filter(
        (e) => Math.hypot(e.position.x - this.hero.position.x, e.position.z - this.hero.position.z) <= 8.2
      ).length;
      if (nearbyEnemies >= 1 && this.hero.cdE <= 0) cmd.skillE = true;
    } else if (id === 'volt') {
      // 雷鳴（即時閃電線＋連鎖閃電＋3 層充能瞬步＋無敵暗黑雷球）
      if (this.hero.voltOrbTimer > 0) {
        cmd.moveForward = 1;
        if (dist <= 5.5) cmd.skillE = true;
        return;
      }
      if (dist < 9) {
        cmd.moveForward = -0.8;
        cmd.moveRight = this.strafeDir * 0.7;
        if (this.hero.qCharges > 0 && this.hero.cdQ <= 0) cmd.skillQ = true;
      } else if (dist > 19) {
        cmd.moveForward = 1;
        if (dist <= 24 && this.hero.qCharges > 1 && this.hero.cdQ <= 0) cmd.skillQ = true;
      } else {
        cmd.moveRight = this.strafeDir * 0.8;
      }
      if (dist <= 24) {
        cmd.primary = true;
        if (this.hero.cdSecondary <= 0) cmd.secondary = true;
        if (dist <= 11 && target.targetKind === 'hero' && this.hero.cdE <= 0) cmd.skillE = true;
      }
    } else if (id === 'frostfang') {
      // 霜牙（反握冰短匕近戰＋右鍵飛刀標記＋Q 冰凍背刺＋E 貼臉極寒刺骨）
      const hasMarked = enemyHeroes.some(
        (e) => e.alive && e.frostMarkOwnerId === this.hero.id && e.frostMarkTimer > 0
      );
      if (hasMarked && this.hero.cdQ <= 0) {
        cmd.skillQ = true;
        return;
      }
      if (dist > 3.6) {
        cmd.moveForward = 1;
        cmd.moveRight = this.strafeDir * 0.4;
        if (dist <= 22 && target.targetKind === 'hero' && this.hero.cdSecondary <= 0) cmd.secondary = true;
      } else {
        cmd.moveForward = 0.35;
        cmd.moveRight = this.strafeDir * 0.85;
        cmd.primary = true;
        if (target.targetKind === 'hero' && dist <= 3.3 && this.hero.cdE <= 0) cmd.skillE = true;
      }
    } else if (id === 'pulse') {
      // 律動（純輔助音樂波動＋護盾加速＋升起音浪保排＋免控狂響音場）
      if (dist < 8.5) {
        cmd.moveForward = -0.8;
        if (this.hero.cdQ <= 0) cmd.skillQ = true;
      } else if (dist > 18) {
        cmd.moveForward = 1;
      } else {
        cmd.moveRight = this.strafeDir * 0.65;
      }
      if (this.hero.cdSecondary <= 0) cmd.secondary = true;
      if (dist <= 14 && target.targetKind === 'hero' && this.hero.cdE <= 0) cmd.skillE = true;
      if (this.hero.cdPrimary <= 0) cmd.primary = true;
    }
  }

  private pickCombatTarget(
    eyeOrigin: Vec3,
    world: CollisionWorld,
    enemyHeroes: Hero[],
    enemyMinions: CombatTarget[],
    enemyTowers: Array<CombatTarget & { isShielded(): boolean; isProtected(): boolean }>,
    enemyCore: (CombatTarget & { isProtected(): boolean }) | null
  ): CombatTarget | null {
    const detectRange = this.hero.heroId === 'shadowblade' ? 28 : 25;
    let best: CombatTarget | null = null;
    let bestScore = Infinity;

    const canSee = (t: CombatTarget): boolean =>
      world.hasLineOfSight(eyeOrigin, {
        x: t.position.x,
        y: t.position.y + Math.min(1.8, t.height * 0.6),
        z: t.position.z,
      });

    // 1. 敵方英雄（必須有真實視線才開火，不穿牆打人！）
    for (const h of enemyHeroes) {
      if (h.stealthTimer > 0) continue;
      const d = Math.hypot(h.position.x - this.hero.position.x, h.position.z - this.hero.position.z);
      if (d > detectRange) continue;
      if (!canSee(h)) continue;
      const squishyBonus =
        this.hero.config.roleGroup === 'assassin' &&
        (h.config.roleGroup === 'marksman' || h.config.roleGroup === 'mage' || h.config.roleGroup === 'support')
          ? -7
          : -2;
      const score = d + squishyBonus;
      if (score < bestScore) {
        bestScore = score;
        best = h;
      }
    }

    // 2. 敵方小兵
    for (const m of enemyMinions) {
      const d = Math.hypot(m.position.x - this.hero.position.x, m.position.z - this.hero.position.z);
      if (d > detectRange - 2) continue;
      if (!canSee(m)) continue;
      if (d < bestScore) {
        bestScore = d;
        best = m;
      }
    }

    // 3. 護盾已關閉且可視的敵方防禦塔
    for (const t of enemyTowers) {
      if (t.isProtected() || t.isShielded()) continue;
      const d = Math.hypot(t.position.x - this.hero.position.x, t.position.z - this.hero.position.z);
      if (d > 22) continue;
      if (!canSee(t)) continue;
      if (d + 1.5 < bestScore) {
        bestScore = d + 1.5;
        best = t;
      }
    }

    // 4. 可攻擊且可視的敵方主堡
    if (enemyCore && enemyCore.alive && !enemyCore.isProtected()) {
      const d = Math.hypot(
        enemyCore.position.x - this.hero.position.x,
        enemyCore.position.z - this.hero.position.z
      );
      if (d <= 24 && d < bestScore && canSee(enemyCore)) {
        best = enemyCore;
      }
    }

    return best;
  }

  private aimAtTarget(
    eyeOrigin: Vec3,
    target: CombatTarget,
    applyHumanInaccuracy = false
  ): { yaw: number; pitch: number; dir: Vec3 } {
    const base = this.aimAtPoint(eyeOrigin, {
      x: target.position.x,
      y: target.position.y + Math.min(1.8, target.height * 0.58),
      z: target.position.z,
    });
    if (!applyHumanInaccuracy || target.targetKind === 'tower' || target.targetKind === 'core') {
      return base;
    }
    // 依距離微調人類級準心誤差（近戰貼身較穩，中遠距離自然散佈，不會像開鎖頭外掛！）
    const dist = Math.hypot(
      target.position.x - eyeOrigin.x,
      target.position.z - eyeOrigin.z
    );
    const distScale = Math.min(1.25, Math.max(0.55, dist / 14));
    const yaw = base.yaw + this.aimErrorYaw * distScale;
    const pitch = base.pitch + this.aimErrorPitch * distScale;
    const cosP = Math.cos(pitch);
    const dir = normalizeVec3({
      x: -Math.sin(yaw) * cosP,
      y: Math.sin(pitch),
      z: -Math.cos(yaw) * cosP,
    });
    return { yaw, pitch, dir };
  }

  private aimAtPoint(eyeOrigin: Vec3, pt: Vec3): { yaw: number; pitch: number; dir: Vec3 } {
    const delta = subVec3(pt, eyeOrigin);
    const dir = normalizeVec3(delta);
    // aimYaw = 0 朝向 -Z -> atan2(-dx, -dz)
    const yaw = Math.atan2(-delta.x, -delta.z);
    const horiz = Math.hypot(delta.x, delta.z);
    const pitch = Math.atan2(delta.y, Math.max(0.01, horiz));
    return { yaw, pitch, dir };
  }
}

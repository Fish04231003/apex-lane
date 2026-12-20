import * as THREE from 'three';
import { ArenaRenderer } from '../engine/ArenaRenderer';
import { NetVfxEvent, VfxManager } from '../engine/VfxManager';
import { Hero } from '../entities/Hero';
import { Minion } from '../entities/Minion';
import { PayloadCart } from '../entities/PayloadCart';
import {
  NetFeedbackEvent,
  NetHeroSnap,
  NetMinionSnap,
  NetPayloadSnap,
  NetProjectileSnap,
  NetWallSnap,
  NetWorldSnapshot,
} from '../net/MultiplayerClient';
import { HeroAIController } from './ai/HeroAIController';
import { CombatSystem, DestructibleWall } from './CombatSystem';
import { LaneSystem } from './LaneSystem';
import { ArenaDefinition, createArenaDefinition, LaneId } from './map/ArenaData';
import { createEliminationArenaDefinition } from './map/ArenaDataElimination';
import { createPayloadArenaDefinition } from './map/ArenaDataPayload';
import { createTDMArenaDefinition } from './map/ArenaDataTDM';
import { CollisionWorld } from './physics/CollisionWorld';
import { HERO_CONFIGS, HeroId, KillFeedEvent } from './types/HeroTypes';
import { createDefaultMatchConfig, MatchConfig } from './types/MatchConfig';
import { Team, Vec3 } from './types/Team';

/**
 * 雙模式（經典三路推塔 / 團隊殲滅戰）與單機／多人連線房間共用的對戰狀態容器
 */
export class GameState {
  public readonly config: MatchConfig;
  public readonly arena: ArenaDefinition;
  public readonly collisionWorld: CollisionWorld;
  public readonly player: Hero;
  public readonly humanHeroes = new Map<string, Hero>();
  public readonly aiControllers: HeroAIController[] = [];
  public readonly allHeroes: Hero[] = [];
  public readonly lane: LaneSystem;
  public readonly combat: CombatSystem;
  public readonly payloadCart: PayloadCart | null;
  public readonly healthPackTimers = new Map<string, number>();

  public elapsedTime = 0;
  public matchTime = 0;
  public winner: Team | null = null;
  public towerTargetingPlayer = false;
  public playerMinionKills = 0;
  public playerTowerKills = 0;

  // 殲滅模式（單命多回合搶勝制）專屬狀態
  public elimBlueWins = 0;
  public elimRedWins = 0;
  public elimRound = 1;
  public elimRoundTime = 0;
  public readonly elimRoundTimeLimit = 120;
  public elimPendingResetTimer = 0;
  public elimBannerText = '';
  public elimBannerTimer = 0;

  // 護送推進模式（兩回合互換攻守＋中繼檢查點＋加時賽）專屬狀態
  public payloadRound: 1 | 2 = 1;
  public payloadAttackerTeam: Team = 'blue';
  public payloadTimeRemaining = 180;
  public payloadRoundElapsed = 0;
  public payloadOvertimeRemaining = 0;
  public payloadRound1Progress = 0;
  public payloadRound1Time = 0;
  public payloadHalftimeTimer = 0;
  public payloadBannerText = '';
  public payloadBannerTimer = 0;

  // 客端插值目標表、本地預測歷史緩衝、飛行中投射物、石牆同步、影刃 8 秒影分身與晨光牽線群組
  private readonly guestTargetPos = new Map<string, { pos: Vec3; yaw: number }>();
  private readonly guestLocalHistory: Array<{ t: number; pos: Vec3 }> = [];
  public readonly guestProjectileGroup = new THREE.Group();
  public readonly guestWallGroup = new THREE.Group();
  public readonly guestWalls: DestructibleWall[] = [];
  public readonly shadowCloneGroup = new THREE.Group();
  public readonly healBeamGroup = new THREE.Group();
  private readonly shadowCloneMeshes = new Map<string, THREE.Group>();
  private readonly healBeamMeshes = new Map<
    string,
    { group: THREE.Group; core: THREE.Mesh; glow: THREE.Mesh; ring: THREE.Mesh }
  >();
  private readonly guestProjectiles = new Map<
    string,
    { mesh: THREE.Mesh; targetPos: Vec3 }
  >();

  constructor(config: MatchConfig = createDefaultMatchConfig('push_3lane')) {
    this.config = config;
    this.arena =
      config.mode === 'payload_escort'
        ? createPayloadArenaDefinition()
        : config.mode === 'elimination'
          ? createEliminationArenaDefinition()
          : config.mode === 'team_deathmatch'
            ? createTDMArenaDefinition()
            : createArenaDefinition();
    this.collisionWorld = new CollisionWorld(this.arena);
    this.lane = new LaneSystem(this.arena);
    this.combat = new CombatSystem();
    this.payloadCart = this.arena.payloadTrack
      ? new PayloadCart(this.arena.payloadTrack, this.arena.payloadCheckpointRatio ?? 0.48)
      : null;
    if (this.payloadCart) {
      this.payloadCart.syncCollider(this.collisionWorld);
    }

    const respawnDur =
      config.mode === 'elimination'
        ? 9999
        : config.mode === 'team_deathmatch'
          ? 4.0
          : config.mode === 'payload_escort'
            ? 5.0
            : 6.0;
    const localId = config.localPlayerId ?? 'player-1';

    let foundLocal: Hero | null = null;
    const laneCycle: LaneId[] = ['mid', 'top', 'bot', 'mid', 'bot'];
    let blueSlotIdx = 0;
    let redSlotIdx = 0;
    let aiCount = 0;

    for (const slot of this.config.slots) {
      if (slot.kind === 'empty') continue;
      const offsetIdx = slot.team === 'blue' ? blueSlotIdx++ : redSlotIdx++;
      const spawn =
        offsetIdx === 0
          ? this.arena.spawnPoints[slot.team]
          : this.getOffsetSpawn(slot.team, offsetIdx);

      if (slot.kind === 'player') {
        const pid = slot.playerId ?? 'player-1';
        const isLocal = pid === localId;
        const hero = new Hero(pid, slot.team, slot.heroId, spawn, isLocal);
        hero.respawnDuration = respawnDur;
        hero.setPlayerIdentity(slot.playerName ?? (isLocal ? '你' : '玩家'), true);
        this.allHeroes.push(hero);
        this.humanHeroes.set(pid, hero);
        if (isLocal) foundLocal = hero;
      } else {
        aiCount += 1;
        const bot = new Hero(`${slot.team}-ai-${aiCount}`, slot.team, slot.heroId, spawn, false);
        bot.respawnDuration = respawnDur;
        const lane =
          this.config.mode === 'team_deathmatch' ||
          this.config.mode === 'elimination' ||
          this.config.mode === 'payload_escort'
            ? laneCycle[(aiCount - 1) % laneCycle.length]
            : this.pickLaneForRole(slot.heroId, laneCycle[slot.slotIndex % laneCycle.length]);
        this.allHeroes.push(bot);
        this.aiControllers.push(new HeroAIController(bot, lane, this.arena));
      }
    }

    if (!foundLocal) {
      foundLocal = new Hero(
        localId,
        config.playerTeam,
        config.playerHero,
        this.arena.spawnPoints[config.playerTeam],
        true
      );
      foundLocal.respawnDuration = respawnDur;
      this.allHeroes.push(foundLocal);
      this.humanHeroes.set(localId, foundLocal);
    }

    this.player = foundLocal;
  }

  /**
   * 遠端好友中途離線時：無縫轉交 AI 接管該英雄，不中斷對局！
   */
  public convertHumanToAI(playerId: string): void {
    const hero = this.humanHeroes.get(playerId);
    if (!hero || hero.id === this.player.id) return;
    this.humanHeroes.delete(playerId);
    const lane = this.pickLaneForRole(hero.heroId, 'mid');
    this.aiControllers.push(new HeroAIController(hero, lane, this.arena));
  }

  private pickLaneForRole(heroId: HeroId, fallback: LaneId): LaneId {
    const group = HERO_CONFIGS[heroId].roleGroup;
    if (group === 'assassin') return 'top';
    if (group === 'tank' || group === 'mage') return 'mid';
    if (group === 'marksman' || group === 'support') return 'bot';
    return fallback;
  }

  public getInitialPlayerYaw(): number {
    if (this.arena.mode === 'payload_escort') {
      const isAttacker = this.player.team === this.payloadAttackerTeam;
      return isAttacker ? -Math.PI / 2 : Math.PI * 0.75;
    }
    if (this.arena.mode === 'team_deathmatch' || this.arena.mode === 'elimination') {
      return this.player.team === 'blue' ? 0 : Math.PI;
    }
    return this.player.team === 'blue' ? -Math.PI / 4 : (3 * Math.PI) / 4;
  }

  public getTeamSpawnBase(team: Team): Vec3 {
    const fountain = this.arena.fountains.find((f) => f.team === team);
    return fountain ? { ...fountain.position } : { ...this.arena.spawnPoints[team] };
  }

  public getOffsetSpawn(team: Team, slot: number): Vec3 {
    const base = this.getTeamSpawnBase(team);
    const angle = (slot / 5) * Math.PI * 2;
    const r =
      this.arena.mode === 'team_deathmatch' ||
      this.arena.mode === 'elimination' ||
      this.arena.mode === 'payload_escort'
        ? 3.2
        : 2.6;
    return {
      x: base.x + Math.cos(angle) * r,
      y: base.y,
      z: base.z + Math.sin(angle) * r,
    };
  }

  /**
   * 護送推進模式（兩回合互換攻守＋50% 檢查點加時＋加時賽 OVERTIME）核心步進！
   */
  public updatePayloadMatch(
    dt: number,
    onHealthPackReset?: (packId: string) => void
  ): { winner: Team | null; roundSwapped: boolean } {
    if (this.arena.mode !== 'payload_escort' || !this.payloadCart || this.winner !== null) {
      return { winner: null, roundSwapped: false };
    }

    if (this.payloadBannerTimer > 0) {
      this.payloadBannerTimer = Math.max(0, this.payloadBannerTimer - dt);
      if (this.payloadBannerTimer <= 0) this.payloadBannerText = '';
    }

    // 中場互換攻守倒數轉場中（3.5s）
    if (this.payloadHalftimeTimer > 0) {
      this.payloadHalftimeTimer -= dt;
      if (this.payloadHalftimeTimer <= 0) {
        this.payloadHalftimeTimer = 0;
        this.startPayloadRound2(onHealthPackReset);
        return { winner: null, roundSwapped: true };
      }
      return { winner: null, roundSwapped: false };
    }

    this.payloadRoundElapsed += dt;
    const stepRes = this.payloadCart.update(
      dt,
      this.payloadAttackerTeam,
      this.allHeroes,
      this.collisionWorld
    );

    if (stepRes.checkpointJustReached) {
      this.payloadTimeRemaining += 60;
      this.payloadBannerText = '🚩 抵達中繼檢查點！進度鎖定 ＋ 額外加時 +60 秒！';
      this.payloadBannerTimer = 3.2;
    }

    // 倒數計時與 OVERTIME 加時賽判定
    if (this.payloadTimeRemaining > 0) {
      this.payloadTimeRemaining = Math.max(0, this.payloadTimeRemaining - dt);
      if (this.payloadTimeRemaining <= 0 && this.payloadCart.attackersNear > 0) {
        this.payloadOvertimeRemaining = 4.0;
        this.payloadBannerText = '🔥 進入加時賽 OVERTIME！（攻方離開運載車超過 4 秒即結束）';
        this.payloadBannerTimer = 2.6;
      }
    } else {
      if (this.payloadCart.attackersNear > 0) {
        this.payloadOvertimeRemaining = 4.0;
      } else {
        this.payloadOvertimeRemaining = Math.max(0, this.payloadOvertimeRemaining - dt);
      }
    }

    // 第 2 回合攻方（紅隊）只要推進距離超越第 1 回合（若第 1 回合未達 100%），立刻提前獲勝！
    if (
      this.payloadRound === 2 &&
      this.payloadRound1Progress < 0.995 &&
      this.payloadCart.progress > this.payloadRound1Progress + 0.006
    ) {
      return { winner: 'red', roundSwapped: false };
    }

    const roundEnded =
      stepRes.arrived || (this.payloadTimeRemaining <= 0 && this.payloadOvertimeRemaining <= 0);
    if (!roundEnded) {
      return { winner: null, roundSwapped: false };
    }

    if (this.payloadRound === 1) {
      this.payloadRound1Progress = stepRes.arrived ? 1 : this.payloadCart.progress;
      this.payloadRound1Time = this.payloadRoundElapsed;
      const pct = Math.round(this.payloadRound1Progress * 100);
      this.payloadHalftimeTimer = 3.5;
      this.payloadBannerText = `🔄 中場互換攻守！第 1 回合 藍隊推進 ${pct}% → 第 2 回合改由 紅隊護送！`;
      this.payloadBannerTimer = 3.5;
      return { winner: null, roundSwapped: false };
    }

    // 第 2 回合結算：先比推進距離，雙雙抵達 100% 則比完成耗時！
    const r2Prog = stepRes.arrived ? 1 : this.payloadCart.progress;
    if (r2Prog > this.payloadRound1Progress + 0.004) {
      return { winner: 'red', roundSwapped: false };
    }
    if (this.payloadRound1Progress > r2Prog + 0.004) {
      return { winner: 'blue', roundSwapped: false };
    }
    return {
      winner: this.payloadRoundElapsed < this.payloadRound1Time ? 'red' : 'blue',
      roundSwapped: false,
    };
  }

  private startPayloadRound2(onHealthPackReset?: (packId: string) => void): void {
    this.payloadRound = 2;
    this.payloadAttackerTeam = 'red';
    this.payloadTimeRemaining = 180;
    this.payloadRoundElapsed = 0;
    this.payloadOvertimeRemaining = 0;

    // 互換藍紅雙方的出發基地與溫泉歸屬！
    if (this.arena.fountains.length >= 2) {
      const f0 = this.arena.fountains[0];
      const f1 = this.arena.fountains[1];
      const tmp = f0.team;
      f0.team = f1.team;
      f1.team = tmp;
    }

    this.combat.reset();
    this.payloadCart?.reset(this.collisionWorld);
    this.healthPackTimers.clear();
    for (const pack of this.arena.healthPacks) {
      onHealthPackReset?.(pack.id);
    }

    let blueSlot = 0;
    let redSlot = 0;
    for (const h of this.allHeroes) {
      const idx = h.team === 'blue' ? blueSlot++ : redSlot++;
      const spawn = idx === 0 ? this.getTeamSpawnBase(h.team) : this.getOffsetSpawn(h.team, idx);
      h.resetForNewRound(spawn, true);
      h.respawnDuration = 5.0;
    }
    for (const ai of this.aiControllers) {
      ai.reset();
    }
    const targetPct = Math.round(this.payloadRound1Progress * 100);
    this.payloadBannerText = `🚀 第 2 回合開始！紅隊護送目標：超越 ${targetPct}%！`;
    this.payloadBannerTimer = 2.6;
  }

  public getTeamAliveCount(team: Team): number {
    return this.allHeroes.filter((h) => h.team === team && h.alive).length;
  }

  public getTeamTotalCount(team: Team): number {
    return this.allHeroes.filter((h) => h.team === team).length;
  }

  /**
   * 殲滅模式（每回合單命不復活）回合結算、轉場倒數與跨回合重置
   * 回傳是否剛重置進入新回合（方便重設玩家朝向與醫療包外觀）
   */
  public updateEliminationRound(
    dt: number,
    onHealthPackReset?: (packId: string) => void
  ): { winner: Team | null; roundStarted: boolean } {
    if (this.arena.mode !== 'elimination' || this.winner !== null) {
      return { winner: null, roundStarted: false };
    }

    if (this.elimBannerTimer > 0) {
      this.elimBannerTimer = Math.max(0, this.elimBannerTimer - dt);
      if (this.elimBannerTimer <= 0) this.elimBannerText = '';
    }

    // 回合間轉場倒數中（3.0s 展示本回合勝方，接著全員滿血開新回合！）
    if (this.elimPendingResetTimer > 0) {
      this.elimPendingResetTimer -= dt;
      if (this.elimPendingResetTimer <= 0) {
        this.elimPendingResetTimer = 0;
        this.startNextEliminationRound(onHealthPackReset);
        return { winner: null, roundStarted: true };
      }
      return { winner: null, roundStarted: false };
    }

    this.elimRoundTime += dt;
    const blueAlive = this.getTeamAliveCount('blue');
    const redAlive = this.getTeamAliveCount('red');
    const timeUp = this.elimRoundTime >= this.elimRoundTimeLimit;

    if (blueAlive === 0 || redAlive === 0 || timeUp) {
      let roundWinner: Team;
      if (blueAlive === 0 && redAlive > 0) {
        roundWinner = 'red';
      } else if (redAlive === 0 && blueAlive > 0) {
        roundWinner = 'blue';
      } else if (blueAlive !== redAlive) {
        roundWinner = blueAlive > redAlive ? 'blue' : 'red';
      } else {
        // 同存活人數時比總剩餘血量百分比
        const hpSum = (team: Team) =>
          this.allHeroes
            .filter((h) => h.team === team && h.alive)
            .reduce((acc, h) => acc + h.hp / Math.max(1, h.maxHp), 0);
        roundWinner = hpSum('blue') >= hpSum('red') ? 'blue' : 'red';
      }

      if (roundWinner === 'blue') this.elimBlueWins += 1;
      else this.elimRedWins += 1;

      const goal = Math.max(1, this.config.elimRoundGoal || 3);
      if (this.elimBlueWins >= goal) {
        return { winner: 'blue', roundStarted: false };
      }
      if (this.elimRedWins >= goal) {
        return { winner: 'red', roundStarted: false };
      }

      const teamName = roundWinner === 'blue' ? '藍隊' : '紅隊';
      this.elimPendingResetTimer = 3.0;
      this.elimBannerText = `⚔ ${teamName}拿下第 ${this.elimRound} 回合！（目前比分 藍 ${this.elimBlueWins} : ${this.elimRedWins} 紅）`;
      this.elimBannerTimer = 3.0;
    }

    return { winner: null, roundStarted: false };
  }

  private startNextEliminationRound(onHealthPackReset?: (packId: string) => void): void {
    this.elimRound += 1;
    this.elimRoundTime = 0;
    this.combat.reset();
    this.healthPackTimers.clear();
    for (const pack of this.arena.healthPacks) {
      onHealthPackReset?.(pack.id);
    }

    let blueSlot = 0;
    let redSlot = 0;
    for (const h of this.allHeroes) {
      const idx = h.team === 'blue' ? blueSlot++ : redSlot++;
      const spawn = idx === 0 ? this.arena.spawnPoints[h.team] : this.getOffsetSpawn(h.team, idx);
      h.resetForNewRound(spawn, true);
      h.respawnDuration = 9999;
    }
    for (const ai of this.aiControllers) {
      ai.reset();
    }
    this.elimBannerText = `🔥 第 ${this.elimRound} 回合開始！（每隊僅有一條命）`;
    this.elimBannerTimer = 2.0;
  }

  public getAvailableHealthPackIds(): Set<string> {
    const set = new Set<string>();
    for (const pack of this.arena.healthPacks) {
      if ((this.healthPackTimers.get(pack.id) ?? 0) <= 0) {
        set.add(pack.id);
      }
    }
    return set;
  }

  public getTeamKills(team: Team): number {
    return this.allHeroes
      .filter((h) => h.team === team)
      .reduce((sum, h) => sum + h.kills, 0);
  }

  public checkTDMWinCondition(): Team | null {
    if (this.arena.mode !== 'team_deathmatch') return null;
    const blueKills = this.getTeamKills('blue');
    const redKills = this.getTeamKills('red');
    if (blueKills >= this.config.tdmKillGoal) return 'blue';
    if (redKills >= this.config.tdmKillGoal) return 'red';
    if (this.matchTime >= this.config.tdmTimeLimitSec) {
      if (blueKills > redKills) return 'blue';
      if (redKills > blueKills) return 'red';
      return this.player.team;
    }
    return null;
  }

  /**
   * 房主端（Host）每 50ms 序列化當前權威世界快照（含所有 VFX 彈道、飛行投射物、命中回饋與各玩家 Ping），廣播給所有連線好友！
   */
  public buildNetworkSnapshot(
    killEvents: KillFeedEvent[],
    vfxEvents: NetVfxEvent[],
    feedbackEvents: NetFeedbackEvent[]
  ): NetWorldSnapshot {
    const heroes: NetHeroSnap[] = this.allHeroes.map((h) => ({
      id: h.id,
      pos: { x: +h.position.x.toFixed(2), y: +h.position.y.toFixed(2), z: +h.position.z.toFixed(2) },
      vel: { x: +h.velocity.x.toFixed(2), y: +h.velocity.y.toFixed(2), z: +h.velocity.z.toFixed(2) },
      yaw: +h.facingYaw.toFixed(3),
      hp: h.hp,
      maxHp: h.maxHp,
      tempShieldHp: h.tempShieldHp,
      damageBuffTimer: +h.damageBuffTimer.toFixed(2),
      alive: h.alive,
      respawnTimer: +h.respawnTimer.toFixed(2),
      kills: h.kills,
      deaths: h.deaths,
      assists: h.assists,
      damageDealt: Math.round(h.damageDealt),
      damageTaken: Math.round(h.damageTaken),
      healingDone: Math.round(h.healingDone),
      level: h.level,
      xp: h.xp,
      ammo: h.ammo,
      reloadTimer: +h.reloadTimer.toFixed(2),
      shieldHp: Math.round(h.shieldHp),
      shieldActive: h.shieldActive,
      shieldBrokenTimer: +h.shieldBrokenTimer.toFixed(2),
      stealthTimer: +h.stealthTimer.toFixed(2),
      stunTimer: +h.stunTimer.toFixed(2),
      freezeTimer: +h.freezeTimer.toFixed(2),
      ccImmuneTimer: +h.ccImmuneTimer.toFixed(2),
      lockedByHawkeyeTimer: +h.lockedByHawkeyeTimer.toFixed(2),
      deadeyeTimer: +h.deadeyeTimer.toFixed(2),
      deadeyeLockCount: h.deadeyeLockedIds.size,
      deadeyeLockedIds: h.deadeyeTimer > 0 ? [...h.deadeyeLockedIds] : [],
      shadowCloneTimer: +h.shadowCloneTimer.toFixed(2),
      shadowClonePos: h.shadowClonePos ? { ...h.shadowClonePos } : null,
      healBeamTargetId: h.healBeamTargetId,
      blazeRocketMode: h.blazeRocketMode,
      voltOrbTimer: +h.voltOrbTimer.toFixed(2),
      titanSlamChargeTimer: +h.titanSlamChargeTimer.toFixed(2),
      frostMarkTimer: +h.frostMarkTimer.toFixed(2),
      musicBuffTimer: +h.musicBuffTimer.toFixed(2),
      pulseFieldTimer: +h.pulseFieldTimer.toFixed(2),
      qCharges: h.qCharges,
      slowTimer: +h.slowTimer.toFixed(2),
      overdriveTimer: +h.overdriveTimer.toFixed(2),
      blazeUltTimer: +h.blazeUltTimer.toFixed(2),
      titanDomeTimer: +h.titanDomeTimer.toFixed(2),
      titanDomePos: h.titanDomePos,
      frostfangUltTimer: +h.frostfangUltTimer.toFixed(2),
      hitFlashTimer: +h.hitFlashTimer.toFixed(2),
      recoilAnim: +h.recoilAnim.toFixed(2),
      swingAnim: +h.swingAnim.toFixed(2),
      swingSide: h.swingSide,
      cdPrimary: +h.cdPrimary.toFixed(2),
      cdSecondary: +h.cdSecondary.toFixed(2),
      cdQ: +h.cdQ.toFixed(2),
      cdE: +h.cdE.toFixed(2),
      lastKilledById: h.lastKilledById,
      deathElapsed: +h.deathElapsed.toFixed(2),
      pingMs: h.pingMs,
      damageSource:
        h.recentDamageSources.length > 0
          ? h.recentDamageSources[h.recentDamageSources.length - 1].sourcePos
          : null,
    }));

    const minions: NetMinionSnap[] = this.lane.minions
      .filter((m) => m.alive)
      .map((m) => ({
        id: m.id,
        team: m.team,
        lane: m.lane,
        mType: m.minionType,
        tier: m.tier,
        pos: { x: +m.position.x.toFixed(2), y: +m.position.y.toFixed(2), z: +m.position.z.toFixed(2) },
        yaw: +m.mesh.rotation.y.toFixed(2),
        hp: m.hp,
        maxHp: m.maxHp,
      }));

    const projectiles: NetProjectileSnap[] = this.combat.projectiles
      .filter((p) => p.alive)
      .map((p) => ({
        id: p.id,
        pos: { x: +p.position.x.toFixed(2), y: +p.position.y.toFixed(2), z: +p.position.z.toFixed(2) },
        color: p.color,
        radius: p.radius,
      }));

    const walls: NetWallSnap[] = this.combat.walls
      .filter((w) => w.alive)
      .map((w) => ({
        id: w.id,
        team: w.team,
        pos: { x: +w.position.x.toFixed(2), y: +w.position.y.toFixed(2), z: +w.position.z.toFixed(2) },
        yaw: +w.yaw.toFixed(3),
        hp: w.hp,
        maxHp: w.maxHp,
      }));

    const payloadSnap: NetPayloadSnap | null = this.payloadCart
      ? {
          round: this.payloadRound,
          attackerTeam: this.payloadAttackerTeam,
          progress: +this.payloadCart.progress.toFixed(4),
          status: this.payloadCart.status,
          attackersNear: this.payloadCart.attackersNear,
          defendersNear: this.payloadCart.defendersNear,
          checkpointReached: this.payloadCart.checkpointReached,
          timeRemaining: +this.payloadTimeRemaining.toFixed(1),
          overtimeRemaining: +this.payloadOvertimeRemaining.toFixed(2),
          round1Progress: +this.payloadRound1Progress.toFixed(4),
          round1Time: +this.payloadRound1Time.toFixed(1),
          bannerText: this.payloadBannerText,
          bannerTimer: +this.payloadBannerTimer.toFixed(2),
        }
      : null;

    return {
      matchTime: +this.matchTime.toFixed(2),
      waveTimer: +this.lane.waveTimer.toFixed(1),
      waveCount: this.lane.waveCount,
      minionTier: this.lane.minionTier,
      winner: this.winner,
      elimBlueWins: this.elimBlueWins,
      elimRedWins: this.elimRedWins,
      elimRound: this.elimRound,
      elimRoundTime: +this.elimRoundTime.toFixed(1),
      elimBannerText: this.elimBannerText,
      elimBannerTimer: +this.elimBannerTimer.toFixed(2),
      availableHealthPacks: [...this.getAvailableHealthPackIds()],
      heroes,
      towers: this.lane.towers.map((t) => ({
        id: t.id,
        hp: t.hp,
        alive: t.alive,
        shieldActive: t.isShielded(),
      })),
      cores: this.lane.getAllCoreTargets().map((c) => ({
        team: c.team,
        hp: c.hp,
        alive: c.alive,
      })),
      minions,
      projectiles,
      walls,
      payload: payloadSnap,
      vfxEvents,
      feedbackEvents,
      killEvents,
    };
  }

  /**
   * 客端每步記錄本地預測座標（保留近 2 秒歷史，供收到房主快照時精準比對校正、零橡皮筋拉扯！）
   */
  public recordGuestLocalPos(nowMs: number): void {
    this.guestLocalHistory.push({
      t: nowMs,
      pos: { x: this.player.position.x, y: this.player.position.y, z: this.player.position.z },
    });
    const cutoff = nowMs - 2000;
    while (this.guestLocalHistory.length > 2 && this.guestLocalHistory[0].t < cutoff) {
      this.guestLocalHistory.shift();
    }
  }

  private getGuestHistoricalPos(targetMs: number): Vec3 {
    if (this.guestLocalHistory.length === 0) {
      return this.player.position;
    }
    for (let i = this.guestLocalHistory.length - 1; i >= 0; i--) {
      if (this.guestLocalHistory[i].t <= targetMs) {
        return this.guestLocalHistory[i].pos;
      }
    }
    return this.guestLocalHistory[0].pos;
  }

  /**
   * 客端（Guest）套用房主廣播的權威世界快照，同步 3D 狀態、防禦塔倒塌、子彈彈道與能量球！
   */
  public applyNetworkSnapshot(
    snap: NetWorldSnapshot,
    arenaRenderer: ArenaRenderer,
    vfx: VfxManager,
    estimatedLagMs = 160
  ): void {
    this.matchTime = snap.matchTime;
    this.lane.waveTimer = snap.waveTimer;
    this.lane.waveCount = snap.waveCount;
    this.lane.minionTier = snap.minionTier;
    this.winner = snap.winner;
    if (typeof snap.elimBlueWins === 'number') this.elimBlueWins = snap.elimBlueWins;
    if (typeof snap.elimRedWins === 'number') this.elimRedWins = snap.elimRedWins;
    if (typeof snap.elimRound === 'number') this.elimRound = snap.elimRound;
    if (typeof snap.elimRoundTime === 'number') this.elimRoundTime = snap.elimRoundTime;
    if (typeof snap.elimBannerText === 'string') this.elimBannerText = snap.elimBannerText;
    if (typeof snap.elimBannerTimer === 'number') this.elimBannerTimer = snap.elimBannerTimer;

    if (snap.payload && this.payloadCart) {
      this.payloadRound = snap.payload.round;
      this.payloadAttackerTeam = snap.payload.attackerTeam;
      this.payloadTimeRemaining = snap.payload.timeRemaining;
      this.payloadOvertimeRemaining = snap.payload.overtimeRemaining;
      this.payloadRound1Progress = snap.payload.round1Progress;
      this.payloadRound1Time = snap.payload.round1Time;
      this.payloadBannerText = snap.payload.bannerText;
      this.payloadBannerTimer = snap.payload.bannerTimer;
      this.payloadCart.applyNetworkState(
        snap.payload.progress,
        snap.payload.status,
        snap.payload.attackersNear,
        snap.payload.defendersNear,
        snap.payload.checkpointReached,
        this.collisionWorld
      );
    }

    // 0. 即時重播房主廣播的所有 3D 彈道光束、近戰弧光、爆炸、法陣、閃電與擊殺碎裂！
    if (snap.vfxEvents && snap.vfxEvents.length > 0) {
      vfx.replayNetworkEvents(snap.vfxEvents);
    }

    // 1. 同步醫療包可用狀態
    const avail = new Set(snap.availableHealthPacks);
    for (const pack of this.arena.healthPacks) {
      const isAvail = avail.has(pack.id);
      this.healthPackTimers.set(pack.id, isAvail ? 0 : 10);
      arenaRenderer.setHealthPackAvailable(pack.id, isAvail);
    }

    // 2. 同步全場英雄狀態（保留玩家暱稱＋同步擊殺者與 Ping）
    for (const hs of snap.heroes) {
      const hero = this.allHeroes.find((h) => h.id === hs.id);
      if (!hero) continue;

      const wasAlive = hero.alive;
      const prevHp = hero.hp;
      const prevLevel = hero.level;

      if (hero.id === this.player.id) {
        // 本地客端玩家採「本地即時預測 + 歷史時間點平滑校正」，徹底消除 1 秒移動延遲！
        if (!hs.alive || (!wasAlive && hs.alive)) {
          hero.position = { ...hs.pos };
          hero.velocity = { x: 0, y: 0, z: 0 };
          hero.cameraShakeTimer = 0;
          hero.cameraShakeIntensity = 1.0;
          this.guestLocalHistory.length = 0;
        } else {
          const lagClamped = Math.max(40, Math.min(450, estimatedLagMs));
          const histPos = this.getGuestHistoricalPos(performance.now() - lagClamped);
          const dx = hs.pos.x - histPos.x;
          const dy = hs.pos.y - histPos.y;
          const dz = hs.pos.z - histPos.z;
          const err = Math.hypot(dx, dy, dz);
          const hardControl = hs.stunTimer > 0 || hs.freezeTimer > 0 || hs.deadeyeTimer > 0;

          if (err > 7.5) {
            // 遠距離瞬移（影分身回溯 / 回合重置 / 霜牙瞬移）直接對齊
            hero.position = { ...hs.pos };
            hero.velocity = { ...hs.vel };
            this.guestLocalHistory.length = 0;
          } else if (hardControl) {
            // 暈眩／冰凍／開大定身時平滑拉齊房主位置
            hero.position.x += (hs.pos.x - hero.position.x) * 0.4;
            hero.position.y += (hs.pos.y - hero.position.y) * 0.4;
            hero.position.z += (hs.pos.z - hero.position.z) * 0.4;
          } else if (err > 0.75) {
            // 僅在歷史誤差超過寬容值（例如被擊退／石牆阻擋）時輕微修正，手感絲滑不拉扯！
            const pull = err > 3.2 ? 0.35 : 0.16;
            hero.position.x += dx * pull;
            hero.position.y += dy * pull;
            hero.position.z += dz * pull;
          }
        }
      } else {
        this.guestTargetPos.set(hero.id, { pos: hs.pos, yaw: hs.yaw });
        const jumpDist = Math.hypot(hero.position.x - hs.pos.x, hero.position.z - hs.pos.z);
        if (jumpDist > 8 || (!wasAlive && hs.alive)) {
          hero.position = { ...hs.pos };
        }
        hero.velocity = { ...hs.vel };
        hero.facingYaw = hs.yaw;
      }

      hero.hp = hs.hp;
      hero.maxHp = hs.maxHp;
      hero.tempShieldHp = hs.tempShieldHp;
      hero.damageBuffTimer = hs.damageBuffTimer;
      hero.alive = hs.alive;
      hero.respawnTimer = hs.respawnTimer;
      hero.kills = hs.kills;
      hero.deaths = hs.deaths;
      hero.assists = hs.assists ?? 0;
      hero.damageDealt = hs.damageDealt ?? 0;
      hero.damageTaken = hs.damageTaken ?? 0;
      hero.healingDone = hs.healingDone ?? 0;
      hero.level = hs.level;
      if (hs.level !== prevLevel) {
        hero.refreshLabel();
      }
      hero.xp = hs.xp;
      hero.ammo = hs.ammo;
      hero.reloadTimer = hs.reloadTimer;
      hero.shieldHp = hs.shieldHp;
      hero.shieldActive = hs.shieldActive;
      hero.shieldBrokenTimer = hs.shieldBrokenTimer;
      hero.stealthTimer = hs.stealthTimer;
      hero.stunTimer = hs.stunTimer;
      hero.freezeTimer = hs.freezeTimer ?? 0;
      hero.ccImmuneTimer = hs.ccImmuneTimer ?? 0;
      hero.lockedByHawkeyeTimer = hs.lockedByHawkeyeTimer ?? 0;
      hero.deadeyeTimer = hs.deadeyeTimer ?? 0;
      hero.deadeyeLockedIds.clear();
      if (hs.deadeyeLockedIds) {
        for (const lid of hs.deadeyeLockedIds) hero.deadeyeLockedIds.add(lid);
      }
      hero.shadowCloneTimer = hs.shadowCloneTimer ?? 0;
      hero.shadowClonePos = hs.shadowClonePos ? { ...hs.shadowClonePos } : null;
      hero.healBeamTargetId = hs.healBeamTargetId ?? null;
      hero.blazeRocketMode = Boolean(hs.blazeRocketMode);
      hero.voltOrbTimer = hs.voltOrbTimer ?? 0;
      hero.titanSlamChargeTimer = hs.titanSlamChargeTimer ?? 0;
      hero.frostMarkTimer = hs.frostMarkTimer ?? 0;
      hero.musicBuffTimer = hs.musicBuffTimer ?? 0;
      hero.pulseFieldTimer = hs.pulseFieldTimer ?? 0;
      if (typeof hs.qCharges === 'number') hero.qCharges = hs.qCharges;
      hero.slowTimer = hs.slowTimer;
      hero.overdriveTimer = hs.overdriveTimer;
      hero.blazeUltTimer = hs.blazeUltTimer;
      hero.titanDomeTimer = hs.titanDomeTimer;
      hero.titanDomePos = hs.titanDomePos;
      hero.frostfangUltTimer = hs.frostfangUltTimer;
      hero.hitFlashTimer = hs.hitFlashTimer;
      hero.recoilAnim = hs.recoilAnim;
      hero.swingAnim = hs.swingAnim;
      hero.swingSide = hs.swingSide;
      hero.cdPrimary = hs.cdPrimary;
      hero.cdSecondary = hs.cdSecondary;
      hero.cdQ = hs.cdQ;
      hero.cdE = hs.cdE;
      hero.lastKilledById = hs.lastKilledById;
      hero.deathElapsed = hs.deathElapsed;
      hero.pingMs = hs.pingMs;

      if (hero.id === this.player.id && hs.alive && hs.hp < prevHp) {
        hero.triggerDamageShake(prevHp - hs.hp);
        if (hs.damageSource) {
          hero.recordDamageFrom(hs.damageSource);
        }
      }
    }

    // 3. 同步防禦塔與主堡（徹底同步倒塌消失與護盾球體開關！）
    for (const ts of snap.towers) {
      const tower = this.lane.towers.find((t) => t.id === ts.id);
      if (!tower) continue;
      const justDestroyed = tower.applyNetworkState(ts.hp, ts.alive, ts.shieldActive);
      if (!ts.alive) this.collisionWorld.setBoxActive(tower.colliderId, false);
      if (justDestroyed) {
        vfx.spawnShockwave(tower.position, 10, 0xfacc15, 0.8, 8);
      }
    }
    for (const cs of snap.cores) {
      const core = this.lane.cores[cs.team];
      if (!core) continue;
      const justDestroyed = core.applyNetworkState(cs.hp, cs.alive);
      if (justDestroyed) {
        vfx.spawnShockwave(core.position, 16, cs.team === 'red' ? 0x38bdf8 : 0xef4444, 1.0, 12);
      }
    }

    // 4. 同步飛行中的能量球／冰鏢／光彈／小兵子彈
    const activeProjIds = new Set<string>();
    for (const ps of snap.projectiles ?? []) {
      activeProjIds.add(ps.id);
      let entry = this.guestProjectiles.get(ps.id);
      if (!entry) {
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(Math.max(0.18, ps.radius), 10, 10),
          new THREE.MeshBasicMaterial({ color: ps.color })
        );
        mesh.position.set(ps.pos.x, ps.pos.y, ps.pos.z);
        this.guestProjectileGroup.add(mesh);
        entry = { mesh, targetPos: { ...ps.pos } };
        this.guestProjectiles.set(ps.id, entry);
      } else {
        entry.targetPos = { ...ps.pos };
      }
    }
    for (const [pid, entry] of this.guestProjectiles) {
      if (!activeProjIds.has(pid)) {
        this.guestProjectileGroup.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        this.guestProjectiles.delete(pid);
      }
    }

    // 5. 同步小兵（僅三路模式）
    const activeIds = new Set<string>();
    for (const ms of snap.minions) {
      activeIds.add(ms.id);
      let m = this.lane.minions.find((x) => x.id === ms.id);
      if (!m) {
        m = new Minion(ms.id, ms.team, ms.lane, ms.mType, ms.tier, ms.pos, [ms.pos]);
        this.lane.minions.push(m);
        this.lane.group.add(m.mesh);
      }
      m.position = { ...ms.pos };
      m.hp = ms.hp;
      m.maxHp = ms.maxHp;
      m.alive = true;
      m.mesh.position.set(m.position.x, m.position.y, m.position.z);
      m.mesh.rotation.y = ms.yaw;
    }
    for (let i = this.lane.minions.length - 1; i >= 0; i--) {
      const m = this.lane.minions[i];
      if (!activeIds.has(m.id)) {
        this.lane.group.remove(m.mesh);
        m.dispose();
        this.lane.minions.splice(i, 1);
      }
    }

    // 6. 同步泰坦可破壞石牆（讓客端同樣能看見岩壁模型與血條！）
    const activeWallIds = new Set<string>();
    for (const ws of snap.walls ?? []) {
      activeWallIds.add(ws.id);
      let w = this.guestWalls.find((x) => x.id === ws.id);
      if (!w) {
        w = new DestructibleWall(ws.id, ws.team, ws.pos, ws.yaw);
        this.guestWalls.push(w);
        this.guestWallGroup.add(w.mesh);
        this.collisionWorld.addDynamicBox(w.box);
      }
      w.hp = ws.hp;
      w.maxHp = ws.maxHp;
      w.alive = true;
    }
    for (let i = this.guestWalls.length - 1; i >= 0; i--) {
      const w = this.guestWalls[i];
      if (!activeWallIds.has(w.id)) {
        this.collisionWorld.removeDynamicBox(w.colliderId);
        this.guestWallGroup.remove(w.mesh);
        w.dispose();
        this.guestWalls.splice(i, 1);
      }
    }
  }

  /**
   * 客端每幀平滑插值所有角色與飛行能量球位置（確保 60FPS 絲滑畫面）
   */
  public interpolateGuestVisuals(dt: number): void {
    const blend = 1 - Math.exp(-16 * dt);
    for (const h of this.allHeroes) {
      // 本地存活客端由 predictGuestMovement 60FPS 即時驅動，絕不與快照插值打架！
      if (h.id === this.player.id && h.alive) continue;
      const goal = this.guestTargetPos.get(h.id);
      if (!goal) continue;
      h.position.x += (goal.pos.x - h.position.x) * blend;
      h.position.y += (goal.pos.y - h.position.y) * blend;
      h.position.z += (goal.pos.z - h.position.z) * blend;
    }
    const projBlend = 1 - Math.exp(-22 * dt);
    for (const [, entry] of this.guestProjectiles) {
      entry.mesh.position.x += (entry.targetPos.x - entry.mesh.position.x) * projBlend;
      entry.mesh.position.y += (entry.targetPos.y - entry.mesh.position.y) * projBlend;
      entry.mesh.position.z += (entry.targetPos.z - entry.mesh.position.z) * projBlend;
    }
  }

  /**
   * 同步渲染場上所有影刃的 8 秒發光緋紅 3D 影分身（房主與連線好友同步可見！）
   */
  public syncShadowCloneVisuals(elapsedSec: number): void {
    const activeIds = new Set<string>();
    for (const h of this.allHeroes) {
      if (h.alive && h.shadowCloneTimer > 0 && h.shadowClonePos) {
        activeIds.add(h.id);
        let cloneObj = this.shadowCloneMeshes.get(h.id);
        if (!cloneObj) {
          cloneObj = new THREE.Group();
          const holoMat = new THREE.MeshBasicMaterial({
            color: h.team === 'blue' ? 0x38bdf8 : 0xfb7185,
            transparent: true,
            opacity: 0.48,
            wireframe: false,
          });
          const wireMat = new THREE.MeshBasicMaterial({
            color: 0xfda4af,
            transparent: true,
            opacity: 0.72,
            wireframe: true,
          });
          const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.95, 0.38), holoMat);
          body.position.y = 1.1;
          const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), wireMat);
          head.position.y = 1.78;
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.7, 0.95, 24),
            new THREE.MeshBasicMaterial({
              color: 0xf43f5e,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.8,
            })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.06;
          cloneObj.add(body, head, ring);
          this.shadowCloneGroup.add(cloneObj);
          this.shadowCloneMeshes.set(h.id, cloneObj);
        }
        cloneObj.position.set(
          h.shadowClonePos.x,
          h.shadowClonePos.y + Math.sin(elapsedSec * 5) * 0.08,
          h.shadowClonePos.z
        );
        cloneObj.rotation.y = elapsedSec * 1.4;
      }
    }
    for (const [id, obj] of this.shadowCloneMeshes) {
      if (!activeIds.has(id)) {
        this.shadowCloneGroup.remove(obj);
        obj.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            c.geometry.dispose();
            (c.material as THREE.Material).dispose();
          }
        });
        this.shadowCloneMeshes.delete(id);
      }
    }
  }

  /**
   * 同步渲染場上所有晨光的「連續 60FPS 發光聖光牽線」（真・拉著一條平滑光線，零 0.1s 閃爍！）
   */
  public syncHealBeamVisuals(
    elapsedSec: number,
    localPlayerId: string,
    camera: THREE.PerspectiveCamera
  ): void {
    const activeIds = new Set<string>();
    const upAxis = new THREE.Vector3(0, 1, 0);
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const camForward = new THREE.Vector3();
    camera.matrixWorld.extractBasis(camRight, camUp, camForward);
    camForward.negate();

    for (const h of this.allHeroes) {
      if (!h.alive || !h.healBeamTargetId) continue;
      const target = this.allHeroes.find((x) => x.id === h.healBeamTargetId && x.alive);
      if (!target) continue;

      activeIds.add(h.id);
      let entry = this.healBeamMeshes.get(h.id);
      if (!entry) {
        const group = new THREE.Group();
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, 1, 10, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xfef08a,
            transparent: true,
            opacity: 0.95,
          })
        );
        const glow = new THREE.Mesh(
          new THREE.CylinderGeometry(0.088, 0.088, 1, 10, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0x4ade80,
            transparent: true,
            opacity: 0.42,
            depthWrite: false,
          })
        );
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.62, 0.045, 8, 24),
          new THREE.MeshBasicMaterial({
            color: 0x4ade80,
            transparent: true,
            opacity: 0.78,
          })
        );
        ring.rotation.x = Math.PI / 2;
        group.add(core, glow, ring);
        this.healBeamGroup.add(group);
        entry = { group, core, glow, ring };
        this.healBeamMeshes.set(h.id, entry);
      }

      const startVec =
        h.id === localPlayerId
          ? camera.position
              .clone()
              .addScaledVector(camRight, 0.34)
              .addScaledVector(camUp, -0.22)
              .addScaledVector(camForward, 0.72)
          : (() => {
              const m = h.getWeaponMuzzleWorldPos();
              return new THREE.Vector3(m.x, m.y, m.z);
            })();
      const endVec = new THREE.Vector3(target.position.x, target.position.y + 1.32, target.position.z);
      const delta = endVec.clone().sub(startVec);
      const dist = Math.max(0.05, delta.length());
      const mid = startVec.clone().addScaledVector(delta, 0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(upAxis, delta.clone().normalize());

      const pulse = 1 + Math.sin(elapsedSec * 12) * 0.16;
      entry.core.position.copy(mid);
      entry.core.quaternion.copy(quat);
      entry.core.scale.set(1, dist, 1);

      entry.glow.position.copy(mid);
      entry.glow.quaternion.copy(quat);
      entry.glow.scale.set(pulse, dist, pulse);

      entry.ring.position.set(
        target.position.x,
        target.position.y + 1.15 + Math.sin(elapsedSec * 6) * 0.15,
        target.position.z
      );
      entry.ring.rotation.z = elapsedSec * 3.0;
    }

    for (const [id, entry] of this.healBeamMeshes) {
      if (!activeIds.has(id)) {
        this.healBeamGroup.remove(entry.group);
        entry.group.traverse((c) => {
          if (c instanceof THREE.Mesh) {
            c.geometry.dispose();
            (c.material as THREE.Material).dispose();
          }
        });
        this.healBeamMeshes.delete(id);
      }
    }
  }

  public resetMatch(): void {
    this.matchTime = 0;
    this.winner = null;
    this.elimBlueWins = 0;
    this.elimRedWins = 0;
    this.elimRound = 1;
    this.elimRoundTime = 0;
    this.elimPendingResetTimer = 0;
    this.elimBannerText = '';
    this.elimBannerTimer = 0;
    this.payloadRound = 1;
    this.payloadAttackerTeam = 'blue';
    this.payloadTimeRemaining = 180;
    this.payloadRoundElapsed = 0;
    this.payloadOvertimeRemaining = 0;
    this.payloadRound1Progress = 0;
    this.payloadRound1Time = 0;
    this.payloadHalftimeTimer = 0;
    this.payloadBannerText = '';
    this.payloadBannerTimer = 0;
    if (this.arena.mode === 'payload_escort' && this.arena.fountains.length >= 2) {
      this.arena.fountains[0].team = 'blue';
      this.arena.fountains[1].team = 'red';
    }
    this.payloadCart?.reset(this.collisionWorld);
    this.towerTargetingPlayer = false;
    this.playerMinionKills = 0;
    this.playerTowerKills = 0;
    this.healthPackTimers.clear();
    this.guestTargetPos.clear();

    this.lane.reset(this.collisionWorld);
    this.combat.reset();

    let blueSlot = 0;
    let redSlot = 0;
    for (const h of this.allHeroes) {
      const idx = h.team === 'blue' ? blueSlot++ : redSlot++;
      const spawn = idx === 0 ? this.arena.spawnPoints[h.team] : this.getOffsetSpawn(h.team, idx);
      h.resetForNewMatch(spawn);
    }
    for (const ai of this.aiControllers) {
      ai.reset();
    }
  }

  public dispose(): void {
    this.combat.reset();
    this.guestTargetPos.clear();
    for (const [, entry] of this.guestProjectiles) {
      this.guestProjectileGroup.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();
    }
    this.guestProjectiles.clear();
    for (const [, obj] of this.shadowCloneMeshes) {
      this.shadowCloneGroup.remove(obj);
    }
    this.shadowCloneMeshes.clear();
    for (const [, entry] of this.healBeamMeshes) {
      this.healBeamGroup.remove(entry.group);
    }
    this.healBeamMeshes.clear();
    for (const w of this.guestWalls) {
      this.collisionWorld.removeDynamicBox(w.colliderId);
      this.guestWallGroup.remove(w.mesh);
      w.dispose();
    }
    this.guestWalls.length = 0;
    this.payloadCart?.dispose();
    for (const m of this.lane.minions) {
      this.lane.group.remove(m.mesh);
      m.dispose();
    }
    this.lane.minions.length = 0;
  }
}

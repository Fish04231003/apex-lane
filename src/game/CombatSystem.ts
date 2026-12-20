import * as THREE from 'three';
import { AudioManager } from '../engine/AudioManager';
import { VfxManager } from '../engine/VfxManager';
import { Core } from '../entities/Core';
import { Hero } from '../entities/Hero';
import { intersectSegmentWithShield, Projectile } from '../entities/Projectile';
import { Tower } from '../entities/Tower';
import { NetFeedbackEvent } from '../net/MultiplayerClient';
import {
  ActiveZone,
  AimRay,
  HeroSkillContext,
  HeroStepInput,
  HitscanOptions,
  ProjectileSpawnConfig,
} from './combat/CombatContext';
import { DestructibleWall } from './combat/DestructibleWall';
import { HERO_SKILL_UPDATERS } from './combat/heroes';
import { LaneSystem } from './LaneSystem';
import { ArenaDefinition, BoxCollider } from './map/ArenaData';
import { CollisionWorld } from './physics/CollisionWorld';
import {
  CombatTarget,
  EnergyShieldVolume,
  FloatingTextEvent,
  KillFeedEvent,
} from './types/HeroTypes';
import {
  clamp,
  dotVec3,
  subVec3,
  Team,
  Vec3,
} from './types/Team';

export { DestructibleWall } from './combat/DestructibleWall';
export type { AimRay, HeroStepInput } from './combat/CombatContext';

export interface CombatStepSummary {
  playerTowerKills: number;
  playerMinionKills: number;
  towerTargetingPlayer: boolean;
  winner: Team | null;
}

/**
 * 5v5 全職業核心戰鬥、等級經驗、音效與推塔整合判定系統
 * 玩家與 9 名 AI 英雄完全共用同一套技能、碰撞、距離衰減與能量盾物理管線！
 */
export class CombatSystem {
  public readonly projectileGroup = new THREE.Group();
  public readonly projectiles: Projectile[] = [];
  public readonly wallGroup = new THREE.Group();
  public readonly walls: DestructibleWall[] = [];
  public readonly pendingFloatingTexts: FloatingTextEvent[] = [];
  public readonly pendingKillEvents: KillFeedEvent[] = [];
  public readonly pendingNetFeedback: NetFeedbackEvent[] = [];
  public readonly pendingLocalDamageHits: Array<{ amount: number; isCrit: boolean }> = [];
  public hitMarkerTimer = 0;
  public critMarkerTimer = 0;
  public killMarkerTimer = 0;

  private readonly zones: ActiveZone[] = [];
  private readonly killStreaks = new Map<string, { count: number; timer: number }>();
  private firstBloodClaimed = false;
  private nextProjectileId = 1;
  private nextWallId = 1;
  private stepTowerKills = 0;

  public consumeFloatingTexts(): FloatingTextEvent[] {
    if (this.pendingFloatingTexts.length === 0) return [];
    return this.pendingFloatingTexts.splice(0, this.pendingFloatingTexts.length);
  }

  public consumeKillEvents(): KillFeedEvent[] {
    if (this.pendingKillEvents.length === 0) return [];
    return this.pendingKillEvents.splice(0, this.pendingKillEvents.length);
  }

  public consumeNetFeedback(): NetFeedbackEvent[] {
    if (this.pendingNetFeedback.length === 0) return [];
    return this.pendingNetFeedback.splice(0, this.pendingNetFeedback.length);
  }

  public consumeLocalDamageHits(): Array<{ amount: number; isCrit: boolean }> {
    if (this.pendingLocalDamageHits.length === 0) return [];
    return this.pendingLocalDamageHits.splice(0, this.pendingLocalDamageHits.length);
  }

  public reset(): void {
    for (const p of this.projectiles) {
      this.projectileGroup.remove(p.mesh);
      p.dispose();
    }
    this.projectiles.length = 0;
    for (const w of this.walls) {
      this.wallGroup.remove(w.mesh);
      w.dispose();
    }
    this.walls.length = 0;
    this.zones.length = 0;
    this.pendingFloatingTexts.length = 0;
    this.pendingKillEvents.length = 0;
    this.pendingNetFeedback.length = 0;
    this.pendingLocalDamageHits.length = 0;
    this.killStreaks.clear();
    this.firstBloodClaimed = false;
    this.hitMarkerTimer = 0;
    this.critMarkerTimer = 0;
    this.killMarkerTimer = 0;
  }

  public update(
    dt: number,
    elapsedSec: number,
    heroInputs: HeroStepInput[],
    playerId: string,
    playerTeam: Team,
    lane: LaneSystem,
    arena: ArenaDefinition,
    world: CollisionWorld,
    vfx: VfxManager,
    audio: AudioManager,
    healthPackTimers?: Map<string, number>,
    onHealthPackChange?: (packId: string, available: boolean) => void
  ): CombatStepSummary {
    this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    this.critMarkerTimer = Math.max(0, this.critMarkerTimer - dt);
    this.killMarkerTimer = Math.max(0, this.killMarkerTimer - dt);
    this.stepTowerKills = 0;

    for (const [id, st] of this.killStreaks) {
      st.timer -= dt;
      if (st.timer <= 0) this.killStreaks.delete(id);
    }

    const allHeroes = heroInputs.map((h) => h.hero);
    const heroById = new Map<string, Hero>();
    for (const h of allHeroes) heroById.set(h.id, h);

    // 0. 團隊殲滅戰定時回血包冷卻倒數與重生通知
    if (healthPackTimers && arena.healthPacks.length > 0) {
      for (const pack of arena.healthPacks) {
        const rem = healthPackTimers.get(pack.id) ?? 0;
        if (rem > 0) {
          const next = Math.max(0, rem - dt);
          healthPackTimers.set(pack.id, next);
          if (next <= 0) {
            onHealthPackChange?.(pack.id, true);
            vfx.spawnShockwave(pack.position, 2.2, 0x22c55e, 0.4);
          }
        }
      }
    }

    const allTargets: CombatTarget[] = [
      ...allHeroes,
      ...lane.minions,
      ...lane.towers,
      ...lane.getAllCoreTargets(),
      ...this.walls,
    ];

    // 0b. 結算霜牙 E「極寒刺骨」持續扣血＋逐漸緩速，4 秒滿後結冰並停止扣血！
    for (const h of allHeroes) {
      if (!h.alive || h.frostCurseTimer <= 0) continue;
      h.frostCurseTimer = Math.max(0, h.frostCurseTimer - dt);
      const progress = clamp(1 - h.frostCurseTimer / 4.0, 0, 1);
      const slowFactor = 0.82 - 0.47 * progress;
      h.applySlow(0.25, slowFactor);

      h.frostCurseTickTimer -= dt;
      if (h.frostCurseTickTimer <= 0 && h.frostCurseTimer > 0) {
        h.frostCurseTickTimer = 1.0;
        const curseOwner = h.frostCurseOwnerId ? heroById.get(h.frostCurseOwnerId) ?? null : null;
        this.applyDamageWithEvents(
          curseOwner,
          h.frostCurseOwnerId ?? '',
          h,
          36,
          { x: h.position.x, y: h.position.y + 1.4, z: h.position.z },
          false,
          0x67e8f9,
          lane,
          world,
          vfx,
          audio,
          playerId,
          allHeroes,
          ' 寒毒'
        );
      }

      if (h.frostCurseTimer <= 0 && h.alive) {
        h.frostCurseOwnerId = null;
        h.applyFreeze(2.2);
        vfx.spawnShockwave(h.position, 2.8, 0x22d3ee, 0.45);
        if (h.id === playerId) {
          this.pendingFloatingTexts.push({
            position: { x: h.position.x, y: h.position.y + 2.2, z: h.position.z },
            text: '❄ 極寒冰凍 2.2s！',
            kind: 'status',
          });
        }
      }
    }

    const collectShields = (): EnergyShieldVolume[] => {
      const list: EnergyShieldVolume[] = [];
      for (const h of allHeroes) {
        const sh = h.getEnergyShieldVolume();
        if (sh) list.push(sh);
      }
      return list;
    };

    const activeShields = collectShields();

    // 1. 處理全場 10 名英雄（玩家＋9 名 AI）跳板、溫泉與技能施放
    for (const entry of heroInputs) {
      const { hero, cmd, aimRay, isLocalPlayer } = entry;

      // 1a. 立體彈跳板檢測
      if (hero.alive && hero.jumpPadCooldown <= 0 && hero.position.y < 1.2) {
        for (const pad of arena.jumpPads) {
          const d = Math.hypot(hero.position.x - pad.position.x, hero.position.z - pad.position.z);
          if (d <= pad.radius) {
            hero.velocity.x = pad.launchVelocity.x;
            hero.velocity.y = pad.launchVelocity.y;
            hero.velocity.z = pad.launchVelocity.z;
            hero.grounded = false;
            hero.jumpPadCooldown = 0.85;
            vfx.spawnShockwave(pad.position, 2.8, 0x22d3ee, 0.38);
            if (isLocalPlayer) audio.playJumpPad();
            break;
          }
        }
      }

      // 1b. 雙方溫泉快速回血（殲滅模式單命規則不提供溫泉回血，避免縮在出生點無限補血！）
      const teamFountain = arena.fountains.find((f) => f.team === hero.team);
      if (arena.mode !== 'elimination' && hero.alive && teamFountain && hero.hp < hero.maxHp) {
        const d = Math.hypot(
          hero.position.x - teamFountain.position.x,
          hero.position.z - teamFountain.position.z
        );
        if (d <= teamFountain.radius + 1.0) {
          hero.heal(260 * dt);
        }
      }

      // 1b-2. 團隊殲滅戰地圖定時醫療包拾取（+220 HP，18s 重生）
      if (hero.alive && hero.hp < hero.maxHp && healthPackTimers && arena.healthPacks.length > 0) {
        for (const pack of arena.healthPacks) {
          if ((healthPackTimers.get(pack.id) ?? 0) > 0) continue;
          const d = Math.hypot(
            hero.position.x - pack.position.x,
            hero.position.z - pack.position.z
          );
          if (d <= pack.radius + hero.radius + 0.35) {
            const healed = hero.heal(220);
            if (healed > 0) {
              healthPackTimers.set(pack.id, 18.0);
              onHealthPackChange?.(pack.id, false);
              vfx.spawnShockwave(pack.position, 2.8, 0x4ade80, 0.45);
              if (isLocalPlayer) {
                audio.playHealChime();
                this.pendingFloatingTexts.push({
                  position: { x: hero.position.x, y: hero.position.y + 1.9, z: hero.position.z },
                  text: `+${healed} 戰地醫療包`,
                  kind: 'heal',
                });
              }
            }
          }
        }
      }

      // 1c. 透過獨立英雄技能模組插件表執行各英雄普攻與技能（暈眩／冰凍時無法動作）
      if (hero.alive && hero.stunTimer <= 0 && hero.freezeTimer <= 0) {
        const managesGroundPreview = hero.heroId === 'starwhisper' || hero.heroId === 'dawnlight';
        if (isLocalPlayer && !managesGroundPreview) {
          vfx.setGroundPreview(false);
        }

        const skillCtx: HeroSkillContext = {
          dt,
          hero,
          cmd,
          aimRay,
          isLocal: isLocalPlayer,
          targets: allTargets,
          shields: activeShields,
          arena,
          world,
          vfx,
          audio,
          playerId,
          allHeroes,
          applyDamage: (target, damage, hitPoint, isCrit, vfxColor, extraSuffix = '', damageSourcePos) =>
            this.applyDamageWithEvents(
              hero,
              hero.id,
              target,
              damage,
              hitPoint,
              isCrit,
              vfxColor,
              lane,
              world,
              vfx,
              audio,
              playerId,
              allHeroes,
              extraSuffix,
              damageSourcePos
            ),
          fireHitscan: (ray: AimRay, opts: HitscanOptions) =>
            this.fireHitscanRay(
              hero,
              ray,
              allTargets,
              activeShields,
              lane,
              world,
              vfx,
              audio,
              playerId,
              allHeroes,
              opts
            ),
          spawnProjectile: (cfg: ProjectileSpawnConfig) => this.spawnProjectile(cfg),
          addZone: (zone: ActiveZone) => {
            this.zones.push(zone);
          },
          spawnStoneWall: (center: Vec3, yaw: number) => {
            const wall = new DestructibleWall(
              `wall-${this.nextWallId++}`,
              hero.team,
              center,
              yaw
            );
            this.walls.push(wall);
            this.wallGroup.add(wall.mesh);
            world.addDynamicBox(wall.box);
          },
          findHomingTarget: (maxRange: number, maxAngleDeg: number, includeInjuredAllies: boolean) =>
            this.findHomingTarget(hero, aimRay, allTargets, maxRange, maxAngleDeg, includeInjuredAllies),
          computeGroundTargetPoint: (maxRange: number) =>
            this.computeGroundTargetPoint(hero.position, aimRay, arena, world, maxRange),
          isMeleeTargetHit: (target: CombatTarget, range: number, arcDeg: number) =>
            this.isMeleeTargetHit(hero, aimRay, target, range, arcDeg),
          pushFloatingText: (event: FloatingTextEvent) => {
            this.pendingFloatingTexts.push(event);
          },
          pushNetFeedback: (event: NetFeedbackEvent) => {
            this.pendingNetFeedback.push(event);
          },
          triggerLocalHitMarker: (duration: number) => {
            this.hitMarkerTimer = Math.max(this.hitMarkerTimer, duration);
          },
          playSound: (playFn: () => void, maxDist = 44) => {
            if (isLocalPlayer) {
              playFn();
            } else {
              audio.playSpatial(hero.position, maxDist, playFn);
            }
          },
        };

        HERO_SKILL_UPDATERS[hero.heroId](skillCtx);
      } else {
        hero.healBeamTargetId = null;
        if (isLocalPlayer) vfx.setGroundPreview(false);
      }

      hero.prevQ = cmd.skillQ;
      hero.prevE = cmd.skillE;
      hero.prevSecondary = cmd.secondary;
    }

    // 2. 更新三路小兵、12 座防禦塔雷射與雙主堡（將可破壞岩壁納入目標，讓小兵也能敲碎泰坦石牆！）
    const laneEvents = lane.update(dt, elapsedSec, world, [...allHeroes, ...this.walls], playerId, playerTeam, vfx);
    for (const shot of laneEvents.minionShots) {
      this.spawnProjectile({
        ownerId: shot.ownerId,
        team: shot.team,
        kind: 'enemy_bolt',
        origin: shot.origin,
        direction: shot.direction,
        speed: 20,
        damage: shot.damage,
        falloffStart: 12,
        maxRange: 20,
        radius: 0.2,
        maxLifetime: 1.5,
        color: shot.color,
      });
    }
    if (laneEvents.floatingTexts.length > 0) {
      this.pendingFloatingTexts.push(...laneEvents.floatingTexts);
    }
    if (laneEvents.playerDamageSources.length > 0) {
      const playerHero = heroById.get(playerId);
      if (playerHero) {
        for (const src of laneEvents.playerDamageSources) {
          playerHero.recordDamageFrom(src);
        }
      }
    }
    if (laneEvents.playerMinionKills > 0) {
      const playerHero = heroById.get(playerId);
      if (playerHero) {
        this.grantHeroXp(playerHero, laneEvents.playerMinionKills * 40, playerId, vfx, audio);
      }
    }

    // 3. 更新所有飛行投射物（最優先檢測所有坦克立體能量盾物理攔截！）
    const updatedShields = collectShields();
    const updatedAllTargets: CombatTarget[] = [
      ...allHeroes,
      ...lane.minions,
      ...lane.towers,
      ...lane.getAllCoreTargets(),
      ...this.walls,
    ];

    const activeDomes = allHeroes
      .filter((h) => h.alive && h.titanDomeTimer > 0)
      .map((h) => ({ team: h.team, center: h.titanDomePos, radius: 7.5 }));

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      const prevDistToDomes = activeDomes.map((d) =>
        Math.hypot(proj.position.x - d.center.x, proj.position.z - d.center.z)
      );
      const hit = proj.step(dt, world, updatedAllTargets, updatedShields);

      // 泰坦 360° 防禦穹頂攔截從外部射入的敵方投射物！
      let blockedByDome = false;
      for (let dIdx = 0; dIdx < activeDomes.length; dIdx++) {
        const dome = activeDomes[dIdx];
        if (dome.team === proj.team) continue;
        const curDist = Math.hypot(proj.position.x - dome.center.x, proj.position.z - dome.center.z);
        if (prevDistToDomes[dIdx] >= dome.radius - 0.3 && curDist <= dome.radius + 0.2 && proj.position.y <= dome.radius) {
          vfx.spawnImpactBurst(proj.position, 0x2dd4bf, 0.55);
          proj.alive = false;
          blockedByDome = true;
          break;
        }
      }

      if (!blockedByDome && hit) {
        const attacker = heroById.get(proj.ownerId) ?? null;

        if (proj.kind === 'fire_grenade') {
          // 赤焰右鍵燃燒彈：落地或命中任何物體皆留下 5 秒燃燒火海！
          const poolCenter: Vec3 = { x: hit.point.x, y: Math.max(0.06, Math.min(hit.point.y, 0.25)), z: hit.point.z };
          vfx.spawnShockwave(poolCenter, 4.6, 0xf97316, 0.45, 2.6);
          vfx.spawnPersistentZone(poolCenter, 4.6, 0xf97316, 5.0);
          if (proj.ownerId === playerId) audio.playShotgunBlast();
          else audio.playSpatial(poolCenter, 52, () => audio.playShotgunBlast());
          this.zones.push({
            kind: 'fire_pool',
            ownerId: proj.ownerId,
            team: proj.team,
            center: poolCenter,
            radius: 4.6,
            remaining: 5.0,
            tickTimer: 0.08,
          });
        } else if (proj.kind === 'rocket') {
          // 赤焰 E 重型火箭筒：6.2m 超大爆炸，對敵人高傷擊飛，對自己也會造成傷害與擊飛！
          const blastCenter = hit.point;
          const dmgMult = attacker ? attacker.getDamageMultiplier() : 1;
          vfx.spawnShockwave(blastCenter, 6.2, 0xf97316, 0.65, 5.2);
          vfx.spawnImpactBurst(blastCenter, 0xfde047, 1.35);
          if (proj.ownerId === playerId) audio.playShotgunBlast();
          else audio.playSpatial(blastCenter, 68, () => audio.playShotgunBlast());

          for (const t of updatedAllTargets) {
            if (!t.alive) continue;
            const isSelf = t.id === proj.ownerId;
            const isWall = t.targetKind === 'wall';
            if (!isSelf && !isWall && t.team === proj.team) continue;

            const dx = t.position.x - blastCenter.x;
            const dz = t.position.z - blastCenter.z;
            const dy = Math.abs(t.position.y + 1.0 - blastCenter.y);
            const dist = Math.hypot(dx, dz);
            if (dist <= 6.2 + t.radius && dy <= 4.8) {
              const nx = dist > 0.05 ? dx / dist : 0;
              const nz = dist > 0.05 ? dz / dist : -1;
              if (isSelf && t instanceof Hero) {
                t.takeDamage(85, proj.ownerId);
                t.applyKnockback({ x: nx * 13.5, y: 9.2, z: nz * 13.5 });
                if (t.id === playerId) {
                  this.pendingFloatingTexts.push({
                    position: { x: t.position.x, y: t.position.y + 2.0, z: t.position.z },
                    text: '-85 火箭自傷！',
                    kind: 'damage',
                  });
                }
              } else {
                const dealt = this.applyDamageWithEvents(
                  attacker,
                  proj.ownerId,
                  t,
                  Math.round(220 * dmgMult),
                  { x: t.position.x, y: t.position.y + 1.5, z: t.position.z },
                  true,
                  0xf97316,
                  lane,
                  world,
                  vfx,
                  audio,
                  playerId,
                  allHeroes,
                  ' 火箭重爆',
                  blastCenter
                );
                if (dealt > 0) {
                  t.applyKnockback({ x: nx * 15, y: 7.5, z: nz * 15 });
                }
              }
            }
          }
        } else if (proj.kind === 'boulder') {
          // 泰坦右鍵巨石投擲：直擊目標暈眩 1.2s，落點周圍 4.8m 震飛附近敵人！
          const impactPt = hit.point;
          const dmgMult = attacker ? attacker.getDamageMultiplier() : 1;
          vfx.spawnShockwave(impactPt, 4.8, 0x2dd4bf, 0.45, 2.8);
          vfx.spawnImpactBurst(impactPt, 0x94a3b8, 0.9);
          if (proj.ownerId === playerId) audio.playMeleeSwing(true);
          else audio.playSpatial(impactPt, 48, () => audio.playMeleeSwing(true));

          let directHitId: string | null = null;
          if (hit.type === 'target' && hit.target) {
            directHitId = hit.target.id;
            const dealt = this.applyDamageWithEvents(
              attacker,
              proj.ownerId,
              hit.target,
              Math.round(95 * dmgMult),
              hit.point,
              true,
              0x2dd4bf,
              lane,
              world,
              vfx,
              audio,
              playerId,
              allHeroes,
              ' 巨石暈眩 1.2s',
              impactPt
            );
            if (dealt > 0) {
              hit.target.applyStun(1.2);
            }
          } else if (hit.type === 'shield' && hit.shield) {
            hit.shield.absorbDamage(Math.round(95 * dmgMult));
          }

          for (const t of updatedAllTargets) {
            if (!t.alive || t.id === directHitId || t.id === proj.ownerId) continue;
            if (t.targetKind !== 'wall' && t.team === proj.team) continue;
            const dx = t.position.x - impactPt.x;
            const dz = t.position.z - impactPt.z;
            const dist = Math.hypot(dx, dz);
            if (dist <= 4.8 + t.radius && Math.abs(t.position.y - impactPt.y) <= 3.8) {
              const nx = dist > 0.05 ? dx / dist : 0;
              const nz = dist > 0.05 ? dz / dist : -1;
              const dealt = this.applyDamageWithEvents(
                attacker,
                proj.ownerId,
                t,
                Math.round(55 * dmgMult),
                { x: t.position.x, y: t.position.y + 1.4, z: t.position.z },
                false,
                0x2dd4bf,
                lane,
                world,
                vfx,
                audio,
                playerId,
                allHeroes,
                ' 震飛',
                impactPt
              );
              if (dealt > 0) {
                t.applyKnockback({ x: nx * 13.5, y: 6.2, z: nz * 13.5 });
              }
            }
          }
        } else if (hit.type === 'shield' && hit.shield) {
          const effDmg = proj.getEffectiveDamage();
          if (effDmg > 0) {
            hit.shield.absorbDamage(effDmg);
            vfx.spawnImpactBurst(hit.point, 0x38bdf8, 0.55);
            if (hit.shield.ownerId === playerId || proj.ownerId === playerId) {
              audio.playShieldBlock();
              this.pendingFloatingTexts.push({
                position: { x: hit.point.x, y: hit.point.y + 0.3, z: hit.point.z },
                text: `盾擋 -${effDmg}`,
                kind: 'shield',
              });
            }
            const projOwner = heroById.get(proj.ownerId);
            if (projOwner?.isHuman && projOwner.id !== playerId) {
              this.pendingNetFeedback.push({
                recipientId: projOwner.id,
                kind: 'shield',
                text: `盾擋 -${effDmg}`,
                pos: { x: hit.point.x, y: hit.point.y + 0.3, z: hit.point.z },
              });
            }
          }
        } else if (hit.type === 'ally_heal' && hit.target) {
          const effHeal = proj.getEffectiveHeal();
          const healed = effHeal > 0 ? hit.target.heal(effHeal) : 0;
          if (healed > 0 && attacker) {
            attacker.healingDone += healed;
            if (hit.target instanceof Hero) hit.target.recordHelper(attacker.id);
          }
          vfx.spawnImpactBurst(hit.point, 0x4ade80, 0.42);
          if (healed > 0 && (proj.ownerId === playerId || hit.target.id === playerId)) {
            if (proj.ownerId === playerId) {
              this.hitMarkerTimer = 0.14;
              audio.playHealChime();
            }
            this.pendingFloatingTexts.push({
              position: { x: hit.point.x, y: hit.point.y + 0.45, z: hit.point.z },
              text: `+${healed}`,
              kind: 'heal',
            });
          }
        } else if (hit.type === 'target' && hit.target) {
          const effDmg = proj.getEffectiveDamage();
          if (effDmg > 0) {
            const srcPos: Vec3 = attacker
              ? attacker.position
              : {
                  x: hit.point.x - proj.direction.x * 8,
                  y: hit.point.y,
                  z: hit.point.z - proj.direction.z * 8,
                };
            const isIceDagger = proj.kind === 'ice_dagger';
            const dealt = this.applyDamageWithEvents(
              attacker,
              proj.ownerId,
              hit.target,
              effDmg,
              hit.point,
              isIceDagger,
              proj.color,
              lane,
              world,
              vfx,
              audio,
              playerId,
              allHeroes,
              isIceDagger ? ' ❄ 標記' : '',
              srcPos
            );
            // 霜牙右鍵投擲冰短匕首命中敵方英雄 -> 套上 5 秒頭頂冰晶標記！
            if (isIceDagger && dealt > 0 && hit.target instanceof Hero && hit.target.alive) {
              hit.target.frostMarkTimer = 5.0;
              hit.target.frostMarkOwnerId = proj.ownerId;
            }
          }
        } else {
          vfx.spawnImpactBurst(hit.point, proj.color, 0.28);
        }
      }

      if (!proj.alive) {
        this.projectileGroup.remove(proj.mesh);
        proj.dispose();
        this.projectiles.splice(i, 1);
      }
    }

    // 4. 更新法師、輔助與赤焰地面技能區域
    this.updateZones(dt, heroById, updatedAllTargets, lane, world, vfx, audio, playerId, allHeroes);

    // 4b. 更新泰坦可破壞石頭牆壁（倒數時間或血量歸零即碎裂移除碰撞！）
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const w = this.walls[i];
      w.remaining -= dt;
      if (!w.alive || w.remaining <= 0) {
        w.alive = false;
        world.removeDynamicBox(w.colliderId);
        vfx.spawnShockwave(w.position, 4.2, 0x94a3b8, 0.45, 2.6);
        vfx.spawnImpactBurst({ x: w.position.x, y: 1.8, z: w.position.z }, 0x2dd4bf, 0.9);
        this.wallGroup.remove(w.mesh);
        w.dispose();
        this.walls.splice(i, 1);
      }
    }

    // 5. 同步已毀滅防禦塔碰撞箱
    for (const tower of lane.towers) {
      if (!tower.alive) world.setBoxActive(tower.colliderId, false);
    }

    return {
      playerTowerKills: this.stepTowerKills + laneEvents.playerTowerKills,
      playerMinionKills: laneEvents.playerMinionKills,
      towerTargetingPlayer: laneEvents.towerTargetingPlayer,
      winner: laneEvents.winner,
    };
  }

  private grantHeroXp(
    hero: Hero,
    amount: number,
    playerId: string,
    vfx: VfxManager,
    audio: AudioManager
  ): void {
    const leveledUp = hero.addXp(amount);
    if (leveledUp) {
      vfx.spawnShockwave(hero.position, 4.5, 0xfacc15, 0.65, 5.0);
      if (hero.id === playerId) {
        audio.playLevelUp();
        this.pendingFloatingTexts.push({
          position: { x: hero.position.x, y: hero.position.y + 2.1, z: hero.position.z },
          text: `LEVEL UP! Lv.${hero.level}`,
          kind: 'crit',
        });
      }
    }
  }

  private applyDamageWithEvents(
    attacker: Hero | null,
    attackerId: string,
    target: CombatTarget,
    damage: number,
    hitPoint: Vec3,
    isCrit: boolean,
    vfxColor: number,
    lane: LaneSystem,
    world: CollisionWorld,
    vfx: VfxManager,
    audio: AudioManager,
    playerId: string,
    allHeroes: Hero[],
    extraSuffix = '',
    damageSourcePos?: Vec3
  ): number {
    if (target instanceof Tower && target.isProtected()) {
      if (attackerId === playerId) {
        this.pendingFloatingTexts.push({
          position: { x: hitPoint.x, y: hitPoint.y + 0.6, z: hitPoint.z },
          text: '需先摧毀該路外塔！',
          kind: 'status',
        });
      }
      return 0;
    }
    if (target instanceof Tower && target.isShielded()) {
      vfx.spawnImpactBurst(hitPoint, 0xfb7185, 0.5);
      if (attackerId === playerId) {
        audio.playShieldBlock();
        this.pendingFloatingTexts.push({
          position: { x: hitPoint.x, y: hitPoint.y + 0.65, z: hitPoint.z },
          text: '防禦塔護盾中（需小兵進塔）',
          kind: 'shield',
        });
      }
      return 0;
    }
    if (target instanceof Core && target.isProtected()) {
      if (attackerId === playerId) {
        this.pendingFloatingTexts.push({
          position: { x: hitPoint.x, y: hitPoint.y + 0.8, z: hitPoint.z },
          text: '需先摧毀任意一路內塔！',
          kind: 'status',
        });
      }
      return 0;
    }

    // 坦克正面全向格擋（阻擋來自前方的所有近戰揮砍、突襲、衝鋒、爆炸與遠程傷害！）
    if (target instanceof Hero && target.alive) {
      const srcPos = damageSourcePos ?? attacker?.position ?? hitPoint;
      const block = target.tryBlockFrontAttack(damage, srcPos);
      if (block.blocked) {
        vfx.spawnImpactBurst(hitPoint, 0x38bdf8, 0.6);
        if (target.id === playerId || attackerId === playerId) {
          audio.playShieldBlock();
          this.pendingFloatingTexts.push({
            position: { x: hitPoint.x, y: hitPoint.y + 0.45, z: hitPoint.z },
            text: `盾擋 -${block.absorbed}`,
            kind: 'shield',
          });
        }
        if (attacker?.isHuman && attacker.id !== playerId) {
          this.pendingNetFeedback.push({
            recipientId: attacker.id,
            kind: 'shield',
            text: `盾擋 -${block.absorbed}`,
            pos: { x: hitPoint.x, y: hitPoint.y + 0.45, z: hitPoint.z },
          });
        }
        if (target.isHuman && target.id !== playerId) {
          this.pendingNetFeedback.push({
            recipientId: target.id,
            kind: 'shield',
            text: `盾擋 -${block.absorbed}`,
            pos: { x: hitPoint.x, y: hitPoint.y + 0.45, z: hitPoint.z },
          });
        }
        return 0;
      }
    }

    const wasAlive = target.alive;
    const dealt = target.takeDamage(damage, attackerId);
    vfx.spawnImpactBurst(hitPoint, vfxColor, isCrit ? 0.62 : 0.38);

    // 影刃分身回溯觸發：原地免死瞬移回 8 秒影分身位置＋讀取記錄血量！
    if (target instanceof Hero && target.justRecalledFromClone) {
      target.justRecalledFromClone = false;
      vfx.spawnShockwave(target.position, 4.5, 0xfb7185, 0.55, 3.8);
      if (target.id === playerId) {
        audio.playMagicCast();
        this.pendingFloatingTexts.push({
          position: { x: target.position.x, y: target.position.y + 2.2, z: target.position.z },
          text: '⚡ 影分身回溯！免死重生',
          kind: 'status',
        });
      } else if (target.isHuman) {
        this.pendingNetFeedback.push({
          recipientId: target.id,
          kind: 'heal',
          text: '⚡ 影分身回溯！免死重生',
          pos: { x: target.position.x, y: target.position.y + 2.2, z: target.position.z },
        });
      }
      return dealt;
    }

    if (dealt > 0) {
      if (target instanceof Hero && target.id === playerId) {
        target.recordDamageFrom(damageSourcePos ?? attacker?.position ?? hitPoint);
      }

      if (attacker) {
        attacker.damageDealt += dealt;
        lane.notifyHeroDamagedByHero(attacker, target);
      }

      if (attackerId === playerId) {
        this.hitMarkerTimer = isCrit ? 0.28 : 0.2;
        if (isCrit) this.critMarkerTimer = 0.28;
        this.pendingLocalDamageHits.push({ amount: dealt, isCrit });
        if (attacker) {
          attacker.addCameraShake(isCrit ? 0.09 : 0.045, isCrit ? 0.55 : 0.3);
        }
        audio.playHitConfirm(isCrit);
        this.pendingFloatingTexts.push({
          position: { x: hitPoint.x, y: hitPoint.y + 0.45, z: hitPoint.z },
          text: `${isCrit ? `-${dealt}!` : `-${dealt}`}${extraSuffix}`,
          kind: isCrit ? 'crit' : 'damage',
        });
      } else if (attacker?.isHuman) {
        // 同步即時命中回饋給連線好友（準星命中叉＋音效＋浮動傷害數字＋累計傷害數值！）
        this.pendingNetFeedback.push({
          recipientId: attacker.id,
          kind: isCrit ? 'crit' : 'hit',
          text: `${isCrit ? `-${dealt}!` : `-${dealt}`}${extraSuffix}`,
          pos: { x: hitPoint.x, y: hitPoint.y + 0.45, z: hitPoint.z },
          amount: dealt,
        });
      }

      // 擊殺判定、助攻結算、碎裂死亡特效、連殺播報與經驗值獎勵
      if (wasAlive && !target.alive) {
        if (target instanceof Hero) {
          // 英雄死亡碎裂光爆特效（告別直接消失！）
          vfx.spawnDeathShatter(target.position, target.config.accentHex);

          // 8 秒內傷害過目標的敵隊成員，或輔助過擊殺者的隊友，自動記 1 次助攻！
          const assistTeam: Team = attacker ? attacker.team : target.team === 'blue' ? 'red' : 'blue';
          const assistIds = new Set<string>();
          for (const dmgId of target.recentDamagers.keys()) {
            if (dmgId !== attacker?.id) assistIds.add(dmgId);
          }
          if (attacker) {
            for (const helperId of attacker.recentHelpers.keys()) {
              if (helperId !== attacker.id) assistIds.add(helperId);
            }
          }
          for (const aid of assistIds) {
            const assistHero = allHeroes.find((h) => h.id === aid && h.team === assistTeam);
            if (!assistHero) continue;
            assistHero.assists += 1;
            this.grantHeroXp(assistHero, 55, playerId, vfx, audio);
            if (assistHero.id === playerId) {
              this.pendingFloatingTexts.push({
                position: { x: target.position.x, y: target.position.y + 2.0, z: target.position.z },
                text: `🤝 助攻 ${target.config.name}！+55 XP`,
                kind: 'status',
              });
            }
          }

          if (attacker) {
            attacker.kills += 1;
            this.grantHeroXp(attacker, 130, playerId, vfx, audio);

            const isFirstBlood = !this.firstBloodClaimed;
            this.firstBloodClaimed = true;
            const prev = this.killStreaks.get(attacker.id);
            const nextStreak = prev ? prev.count + 1 : 1;
            this.killStreaks.set(attacker.id, { count: nextStreak, timer: 8.5 });

            this.pendingKillEvents.push({
              killerId: attacker.id,
              killerName: attacker.config.name,
              killerTeam: attacker.team,
              victimId: target.id,
              victimName: target.config.name,
              victimTeam: target.team,
              isFirstBlood,
              streakCount: nextStreak,
            });

            // 霜牙 E 大招被動：大招期間擊殺英雄立刻重置右鍵與 Q 冷卻！
            if (attacker.heroId === 'frostfang' && attacker.frostfangUltTimer > 0) {
              attacker.cdSecondary = 0;
              attacker.cdQ = 0;
              if (attackerId === playerId) {
                this.pendingFloatingTexts.push({
                  position: { x: attacker.position.x, y: attacker.position.y + 2.2, z: attacker.position.z },
                  text: '極寒收割：技能冷卻重置！',
                  kind: 'status',
                });
              }
            }

            if (attackerId === playerId) {
              this.killMarkerTimer = 0.42;
              audio.playKillConfirm(nextStreak);
              this.pendingFloatingTexts.push({
                position: { x: target.position.x, y: target.position.y + 2.3, z: target.position.z },
                text: `☠ 擊殺 ${target.config.name}！+130 XP`,
                kind: 'crit',
              });
            }
          }
        } else if (target.targetKind === 'minion' && attacker && attacker.id !== playerId) {
          this.grantHeroXp(attacker, 35, playerId, vfx, audio);
        } else if (target instanceof Tower) {
          world.setBoxActive(target.colliderId, false);
          vfx.spawnShockwave(target.position, 10, 0xfacc15, 0.8, 8);
          if (attackerId === playerId) this.stepTowerKills += 1;
          // 摧毀防禦塔給予全隊經驗值
          const killerTeam: Team = target.team === 'blue' ? 'red' : 'blue';
          for (const h of allHeroes) {
            if (h.team === killerTeam) {
              this.grantHeroXp(h, 150, playerId, vfx, audio);
            }
          }
          this.pendingFloatingTexts.push({
            position: { x: target.position.x, y: 4.5, z: target.position.z },
            text: `${target.label} 已摧毀！`,
            kind: 'crit',
          });
        }
      }
    }
    return dealt;
  }

  private fireHitscanRay(
    hero: Hero,
    aimRay: AimRay,
    targets: CombatTarget[],
    shields: EnergyShieldVolume[],
    lane: LaneSystem,
    world: CollisionWorld,
    vfx: VfxManager,
    audio: AudioManager,
    playerId: string,
    allHeroes: Hero[],
    opts: {
      damage: number;
      piercing: boolean;
      falloffStart: number;
      maxRange: number;
      beamColor: number;
      beamRadius: number;
      beamDuration: number;
      isCrit: boolean;
      useChainBolt?: boolean;
    }
  ): void {
    const maxDist = opts.maxRange;
    const worldHit = world.raycast(aimRay.origin, aimRay.direction, maxDist, {
      filter: 'movement',
    });
    let maxAllowedDist = worldHit ? worldHit.distance : maxDist;
    let blockedByShield: { shield: EnergyShieldVolume; point: Vec3; dist: number } | null = null;

    const targetCheckDist =
      worldHit &&
      (worldHit.colliderId.startsWith('collider-tower') ||
        worldHit.colliderId.startsWith('collider-core') ||
        worldHit.colliderId.startsWith('collider-wall-'))
        ? Math.min(maxDist, worldHit.distance + 0.5)
        : maxAllowedDist;

    const rayEnd: Vec3 = {
      x: aimRay.origin.x + aimRay.direction.x * maxAllowedDist,
      y: aimRay.origin.y + aimRay.direction.y * maxAllowedDist,
      z: aimRay.origin.z + aimRay.direction.z * maxAllowedDist,
    };

    for (const shield of shields) {
      if (!shield.active || shield.team === hero.team) continue;
      const shHit = intersectSegmentWithShield(aimRay.origin, rayEnd, shield, 0.05);
      if (shHit) {
        const d = shHit.t * maxAllowedDist;
        if (d < maxAllowedDist) {
          maxAllowedDist = d;
          blockedByShield = { shield, point: shHit.point, dist: d };
        }
      }
    }

    // 泰坦 360° 防禦穹頂同樣攔截來自外部的敵方 Hitscan 雷射射線！
    let blockedByDomePoint: Vec3 | null = null;
    for (const domeOwner of allHeroes) {
      if (!domeOwner.alive || domeOwner.titanDomeTimer <= 0 || domeOwner.team === hero.team) continue;
      const domeR = 7.5;
      const ocX = aimRay.origin.x - domeOwner.titanDomePos.x;
      const ocZ = aimRay.origin.z - domeOwner.titanDomePos.z;
      // 僅阻擋從穹頂外部射入的射線（穹頂內部交戰不擋）
      if (ocX * ocX + ocZ * ocZ <= domeR * domeR) continue;
      const a = aimRay.direction.x * aimRay.direction.x + aimRay.direction.z * aimRay.direction.z;
      if (a < 1e-5) continue;
      const b = 2 * (ocX * aimRay.direction.x + ocZ * aimRay.direction.z);
      const c = ocX * ocX + ocZ * ocZ - domeR * domeR;
      const disc = b * b - 4 * a * c;
      if (disc < 0) continue;
      const tHit = (-b - Math.sqrt(disc)) / (2 * a);
      if (tHit > 0.1 && tHit < maxAllowedDist) {
        const py = aimRay.origin.y + aimRay.direction.y * tHit;
        if (py >= 0 && py <= domeR) {
          maxAllowedDist = tHit;
          blockedByShield = null;
          blockedByDomePoint = {
            x: aimRay.origin.x + aimRay.direction.x * tHit,
            y: py,
            z: aimRay.origin.z + aimRay.direction.z * tHit,
          };
        }
      }
    }

    const hits: Array<{ target: CombatTarget; dist: number; point: Vec3 }> = [];
    const hitLimit = blockedByShield ? blockedByShield.dist : blockedByDomePoint ? maxAllowedDist : targetCheckDist;
    for (const target of targets) {
      if (!target.alive || target.id === hero.id) continue;
      if (target.targetKind !== 'wall' && target.team === hero.team) continue;
      const hit =
        target instanceof DestructibleWall
          ? this.rayIntersectBox(aimRay.origin, aimRay.direction, hitLimit, target.box)
          : this.rayIntersectTargetCylinder(aimRay.origin, aimRay.direction, hitLimit, target);
      if (hit) hits.push({ target, dist: hit.dist, point: hit.point });
    }
    hits.sort((a, b) => a.dist - b.dist);

    const muzzle = hero.getWeaponMuzzleWorldPos();
    let finalEndPoint: Vec3 = {
      x: aimRay.origin.x + aimRay.direction.x * maxAllowedDist,
      y: aimRay.origin.y + aimRay.direction.y * maxAllowedDist,
      z: aimRay.origin.z + aimRay.direction.z * maxAllowedDist,
    };

    const calcFalloffDmg = (dist: number): number => {
      if (dist <= opts.falloffStart) return opts.damage;
      if (dist >= opts.maxRange) return 0;
      const t = 1 - (dist - opts.falloffStart) / Math.max(0.01, opts.maxRange - opts.falloffStart);
      return Math.round(opts.damage * Math.max(0, t));
    };

    if (hits.length > 0) {
      const toDamage = opts.piercing ? hits : [hits[0]];
      if (!opts.piercing) finalEndPoint = toDamage[0].point;

      for (const h of toDamage) {
        const scaledDmg = calcFalloffDmg(h.dist);
        if (scaledDmg <= 0) continue;
        this.applyDamageWithEvents(
          hero,
          hero.id,
          h.target,
          scaledDmg,
          h.point,
          opts.isCrit,
          opts.beamColor,
          lane,
          world,
          vfx,
          audio,
          playerId,
          allHeroes
        );
      }
    } else if (blockedByShield) {
      const scaledDmg = calcFalloffDmg(blockedByShield.dist);
      if (scaledDmg > 0) {
        blockedByShield.shield.absorbDamage(scaledDmg);
        finalEndPoint = blockedByShield.point;
        vfx.spawnImpactBurst(blockedByShield.point, 0x38bdf8, 0.55);
        if (blockedByShield.shield.ownerId === playerId || hero.id === playerId) {
          audio.playShieldBlock();
          this.pendingFloatingTexts.push({
            position: {
              x: blockedByShield.point.x,
              y: blockedByShield.point.y + 0.4,
              z: blockedByShield.point.z,
            },
            text: `盾擋 -${scaledDmg}`,
            kind: 'shield',
          });
        }
      }
    } else if (blockedByDomePoint) {
      finalEndPoint = blockedByDomePoint;
      vfx.spawnImpactBurst(blockedByDomePoint, 0x2dd4bf, 0.55);
      if (hero.id === playerId) audio.playShieldBlock();
    } else if (worldHit) {
      vfx.spawnImpactBurst(worldHit.point, opts.beamColor, 0.28);
    }

    if (opts.useChainBolt) {
      vfx.spawnChainBolt(muzzle, finalEndPoint, opts.beamColor);
    } else {
      vfx.spawnBeam(muzzle, finalEndPoint, opts.beamColor, opts.beamRadius, opts.beamDuration);
    }
  }

  private updateZones(
    dt: number,
    heroById: Map<string, Hero>,
    targets: CombatTarget[],
    lane: LaneSystem,
    world: CollisionWorld,
    vfx: VfxManager,
    audio: AudioManager,
    playerId: string,
    allHeroes: Hero[]
  ): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const zone = this.zones[i];
      const attacker = heroById.get(zone.ownerId) ?? null;

      if (zone.kind === 'starburst') {
        zone.timer -= dt;
        if (zone.timer <= 0) {
          vfx.spawnShockwave(zone.center, zone.radius, 0xe879f9, 0.45, 5.5);
          for (const target of targets) {
            if (!target.alive || target.team === zone.team) continue;
            const d = Math.hypot(
              target.position.x - zone.center.x,
              target.position.z - zone.center.z
            );
            const dy = Math.abs(target.position.y - zone.center.y);
            if (d <= zone.radius + target.radius && dy <= 3.5) {
              this.applyDamageWithEvents(
                attacker,
                zone.ownerId,
                target,
                zone.damage,
                { x: target.position.x, y: target.position.y + 1.7, z: target.position.z },
                true,
                0xe879f9,
                lane,
                world,
                vfx,
                audio,
                playerId,
                allHeroes
              );
            }
          }
          this.zones.splice(i, 1);
        }
      } else if (zone.kind === 'delayed_frost') {
        zone.timer -= dt;
        if (zone.timer <= 0) {
          vfx.spawnPersistentZone(zone.center, zone.radius, 0x38bdf8, 4.0);
          vfx.spawnShockwave(zone.center, zone.radius, 0x38bdf8, 0.35);
          this.zones.splice(i, 1);
          this.zones.push({
            kind: 'frost_field',
            ownerId: zone.ownerId,
            team: zone.team,
            center: zone.center,
            radius: zone.radius,
            remaining: 4.0,
            tickTimer: 0.1,
          });
        }
      } else if (zone.kind === 'delayed_starfall') {
        zone.timer -= dt;
        if (zone.timer <= 0) {
          vfx.spawnPersistentZone(zone.center, zone.radius, 0xe879f9, 3.0);
          vfx.spawnShockwave(zone.center, zone.radius, 0xe879f9, 0.4);
          this.zones.splice(i, 1);
          this.zones.push({
            kind: 'starfall_storm',
            ownerId: zone.ownerId,
            team: zone.team,
            center: zone.center,
            radius: zone.radius,
            remaining: 3.0,
            waveTimer: 0.12,
          });
        }
      } else if (zone.kind === 'frost_field') {
        zone.remaining -= dt;
        zone.tickTimer -= dt;
        for (const target of targets) {
          if (!target.alive || target.team === zone.team) continue;
          const d = Math.hypot(
            target.position.x - zone.center.x,
            target.position.z - zone.center.z
          );
          if (d <= zone.radius + target.radius) target.applySlow(0.4, 0.45);
        }
        if (zone.tickTimer <= 0) {
          zone.tickTimer = 0.8;
          for (const target of targets) {
            if (!target.alive || target.team === zone.team) continue;
            const d = Math.hypot(
              target.position.x - zone.center.x,
              target.position.z - zone.center.z
            );
            if (d <= zone.radius + target.radius) {
              this.applyDamageWithEvents(
                attacker,
                zone.ownerId,
                target,
                22,
                { x: target.position.x, y: target.position.y + 1.5, z: target.position.z },
                false,
                0x38bdf8,
                lane,
                world,
                vfx,
                audio,
                playerId,
                allHeroes,
                ' 減速'
              );
            }
          }
        }
        if (zone.remaining <= 0) this.zones.splice(i, 1);
      } else if (zone.kind === 'starfall_storm') {
        zone.remaining -= dt;
        zone.waveTimer -= dt;
        if (zone.waveTimer <= 0) {
          zone.waveTimer = 0.45;
          for (let p = 0; p < 3; p++) {
            const angle = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * (zone.radius - 0.8);
            vfx.spawnSkyPillar(
              {
                x: zone.center.x + Math.cos(angle) * r,
                y: zone.center.y,
                z: zone.center.z + Math.sin(angle) * r,
              },
              1.05,
              p === 0 ? 0xf472b6 : 0xc084fc
            );
          }
          for (const target of targets) {
            if (!target.alive || target.team === zone.team) continue;
            const d = Math.hypot(
              target.position.x - zone.center.x,
              target.position.z - zone.center.z
            );
            if (d <= zone.radius + target.radius) {
              this.applyDamageWithEvents(
                attacker,
                zone.ownerId,
                target,
                72,
                { x: target.position.x, y: target.position.y + 1.8, z: target.position.z },
                true,
                0xe879f9,
                lane,
                world,
                vfx,
                audio,
                playerId,
                allHeroes
              );
            }
          }
        }
        if (zone.remaining <= 0) this.zones.splice(i, 1);
      } else if (zone.kind === 'sanctuary') {
        zone.remaining -= dt;
        zone.tickTimer -= dt;
        if (zone.tickTimer <= 0) {
          zone.tickTimer = 0.7;
          for (const target of targets) {
            if (!target.alive) continue;
            const d = Math.hypot(
              target.position.x - zone.center.x,
              target.position.z - zone.center.z
            );
            if (d > zone.radius + target.radius) continue;

            if (target.team === zone.team) {
              if (target.targetKind === 'tower' || target.targetKind === 'core') continue;
              const healed = target.heal(65);
              if (healed > 0 && attacker) {
                attacker.healingDone += healed;
                if (target instanceof Hero) target.recordHelper(attacker.id);
              }
              if (healed > 0 && (zone.ownerId === playerId || target.id === playerId)) {
                this.pendingFloatingTexts.push({
                  position: { x: target.position.x, y: target.position.y + 1.9, z: target.position.z },
                  text: `+${healed}`,
                  kind: 'heal',
                });
              }
            }
            // 純治療聖域：已移除對敵人的燃燒傷害！
          }
        }
        if (zone.remaining <= 0) this.zones.splice(i, 1);
      } else if (zone.kind === 'fire_pool') {
        zone.remaining -= dt;
        zone.tickTimer -= dt;
        if (zone.tickTimer <= 0) {
          zone.tickTimer = 0.5;
          vfx.spawnImpactBurst(
            {
              x: zone.center.x + (Math.random() - 0.5) * zone.radius,
              y: zone.center.y + 0.35,
              z: zone.center.z + (Math.random() - 0.5) * zone.radius,
            },
            0xf97316,
            0.55
          );
          for (const target of targets) {
            if (!target.alive) continue;
            if (target.targetKind !== 'wall' && target.team === zone.team) continue;
            const d = Math.hypot(
              target.position.x - zone.center.x,
              target.position.z - zone.center.z
            );
            if (d <= zone.radius + target.radius && Math.abs(target.position.y - zone.center.y) <= 2.8) {
              this.applyDamageWithEvents(
                attacker,
                zone.ownerId,
                target,
                28,
                { x: target.position.x, y: target.position.y + 1.3, z: target.position.z },
                false,
                0xf97316,
                lane,
                world,
                vfx,
                audio,
                playerId,
                allHeroes,
                ' 灼燒'
              );
            }
          }
        }
        if (zone.remaining <= 0) this.zones.splice(i, 1);
      }
    }
  }

  private spawnProjectile(
    cfg: Omit<ConstructorParameters<typeof Projectile>[0], 'id'>
  ): void {
    const proj = new Projectile({
      ...cfg,
      id: `proj-${this.nextProjectileId++}`,
    });
    this.projectiles.push(proj);
    this.projectileGroup.add(proj.mesh);
  }

  private findHomingTarget(
    hero: Hero,
    aimRay: AimRay,
    targets: CombatTarget[],
    maxRange: number,
    maxAngleDeg: number,
    includeInjuredAllies: boolean
  ): CombatTarget | null {
    const minCos = Math.cos((maxAngleDeg * Math.PI) / 180);
    let best: CombatTarget | null = null;
    let bestScore = -Infinity;

    for (const t of targets) {
      if (!t.alive || t.id === hero.id) continue;
      const isAlly = t.team === hero.team;
      if (
        isAlly &&
        (!includeInjuredAllies || t.hp >= t.maxHp || t.targetKind === 'tower' || t.targetKind === 'core')
      ) {
        continue;
      }

      const toTarget = subVec3(
        { x: t.position.x, y: t.position.y + Math.min(2.2, t.height * 0.55), z: t.position.z },
        aimRay.origin
      );
      const dist = Math.hypot(toTarget.x, toTarget.y, toTarget.z);
      if (dist > maxRange || dist < 0.5) continue;
      const dir = { x: toTarget.x / dist, y: toTarget.y / dist, z: toTarget.z / dist };
      const align = dotVec3(dir, aimRay.direction);
      if (align < minCos) continue;

      const score = align * 2 - dist / maxRange + (isAlly ? 0.25 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  private computeGroundTargetPoint(
    heroPos: Vec3,
    aimRay: AimRay,
    arena: ArenaDefinition,
    world: CollisionWorld,
    maxRange: number
  ): Vec3 {
    const hit = world.raycast(aimRay.origin, aimRay.direction, maxRange + 8, {
      filter: 'movement',
    });

    let candidate: Vec3;
    if (hit) {
      candidate = { ...hit.point };
    } else {
      candidate = {
        x: aimRay.origin.x + aimRay.direction.x * maxRange,
        y: Math.max(0, aimRay.origin.y + aimRay.direction.y * maxRange),
        z: aimRay.origin.z + aimRay.direction.z * maxRange,
      };
    }

    const dx = candidate.x - heroPos.x;
    const dz = candidate.z - heroPos.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist > maxRange) {
      candidate.x = heroPos.x + (dx / horizDist) * maxRange;
      candidate.z = heroPos.z + (dz / horizDist) * maxRange;
    }

    const maxX = arena.width / 2 - 1.0;
    const maxZ = arena.length / 2 - 1.5;
    candidate.x = clamp(candidate.x, -maxX, maxX);
    candidate.z = clamp(candidate.z, -maxZ, maxZ);

    const dropHit = world.raycast(
      { x: candidate.x, y: Math.max(candidate.y + 0.6, 6.8), z: candidate.z },
      { x: 0, y: -1, z: 0 },
      12,
      { filter: 'movement' }
    );

    return {
      x: candidate.x,
      y: dropHit ? dropHit.point.y : 0,
      z: candidate.z,
    };
  }

  /**
   * 3D 立體近戰扇形判定（支援跳起往下砍、由下往上砍與平砍，徹底解決跳起來近戰打不到人的問題！）
   */
  private isMeleeTargetHit(
    hero: Hero,
    aimRay: AimRay,
    target: CombatTarget,
    range: number,
    arcDeg: number
  ): boolean {
    const attackOriginY = hero.position.y + 1.3;
    const closestTargetY = clamp(attackOriginY, target.position.y, target.position.y + target.height);
    const dx = target.position.x - hero.position.x;
    const dy = closestTargetY - attackOriginY;
    const dz = target.position.z - hero.position.z;

    const horizDist = Math.hypot(dx, dz);
    const dist3D = Math.hypot(dx, dy, dz);
    // 垂直高度容差：即使在跳躍最高點（高出敵人頭頂 2.8m 內）或低地跳劈高處都能紮實命中！
    if (dist3D > range + target.radius + 0.45) return false;
    if (Math.abs(dy) > 3.2) return false;

    // 貼身距離直接判定命中（跳到敵人正頭頂或貼身劈砍皆不空揮）
    if (horizDist < 1.7 + target.radius) return true;

    const halfArcCos = Math.cos(((arcDeg * Math.PI) / 180) / 2);
    // 1. 3D 準星視角方向判定（跳起往下看敵人砍、或往上看跳躍敵人砍！）
    const to3D = { x: dx / Math.max(1e-4, dist3D), y: dy / Math.max(1e-4, dist3D), z: dz / Math.max(1e-4, dist3D) };
    if (dotVec3(to3D, aimRay.direction) >= halfArcCos) return true;

    // 2. 水平面朝向兜底判定（跳躍時維持水平視野揮砍腳下敵人也照樣命中！）
    const fx = -Math.sin(hero.facingYaw);
    const fz = -Math.cos(hero.facingYaw);
    const align2D = (dx / Math.max(1e-4, horizDist)) * fx + (dz / Math.max(1e-4, horizDist)) * fz;
    return align2D >= halfArcCos;
  }

  private rayIntersectBox(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    box: BoxCollider
  ): { dist: number; point: Vec3 } | null {
    let tMin = 0;
    let tMax = maxDist;
    const axes: Array<['x' | 'y' | 'z', number, number]> = [
      ['x', box.min.x, box.max.x],
      ['y', box.min.y, box.max.y],
      ['z', box.min.z, box.max.z],
    ];
    for (const [axis, bMin, bMax] of axes) {
      const o = origin[axis];
      const d = dir[axis];
      if (Math.abs(d) < 1e-8) {
        if (o < bMin || o > bMax) return null;
      } else {
        let t1 = (bMin - o) / d;
        let t2 = (bMax - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) return null;
      }
    }
    if (tMin < 0 || tMin > maxDist) return null;
    return {
      dist: tMin,
      point: {
        x: origin.x + dir.x * tMin,
        y: origin.y + dir.y * tMin,
        z: origin.z + dir.z * tMin,
      },
    };
  }

  private rayIntersectTargetCylinder(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    target: CombatTarget
  ): { dist: number; point: Vec3 } | null {
    const ox = origin.x - target.position.x;
    const oz = origin.z - target.position.z;
    const a = dir.x * dir.x + dir.z * dir.z;
    const hitR = target.radius + 0.16;

    if (a < 1e-8) return null;

    const b = 2 * (ox * dir.x + oz * dir.z);
    const c = ox * ox + oz * oz - hitR * hitR;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;

    const sqrtDisc = Math.sqrt(disc);
    let t = (-b - sqrtDisc) / (2 * a);
    if (t < 0) t = (-b + sqrtDisc) / (2 * a);
    if (t < 0 || t > maxDist) return null;

    const py = origin.y + dir.y * t;
    if (py < target.position.y - 0.1 || py > target.position.y + target.height + 0.15) {
      return null;
    }

    return {
      dist: t,
      point: {
        x: origin.x + dir.x * t,
        y: py,
        z: origin.z + dir.z * t,
      },
    };
  }
}

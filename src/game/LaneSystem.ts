import * as THREE from 'three';
import { VfxManager } from '../engine/VfxManager';
import { Core } from '../entities/Core';
import { Minion, MinionTier, MinionType } from '../entities/Minion';
import { Tower } from '../entities/Tower';
import { ArenaDefinition, LaneId } from './map/ArenaData';
import { CollisionWorld } from './physics/CollisionWorld';
import { CombatTarget, FloatingTextEvent } from './types/HeroTypes';
import { Team, Vec3 } from './types/Team';

export interface MinionProjectileSpawn {
  ownerId: string;
  team: Team;
  origin: Vec3;
  direction: Vec3;
  damage: number;
  color: number;
}

export interface LaneStepEvents {
  minionShots: MinionProjectileSpawn[];
  floatingTexts: FloatingTextEvent[];
  playerDamageSources: Vec3[];
  playerMinionKills: number;
  playerTowerKills: number;
  towerTargetingPlayer: boolean;
  winner: Team | null;
}

/**
 * 三路 MOBA 兵線與防禦塔推塔管理器
 * 負責：每 25 秒於上／中／下三路各出 1 波小兵（2 近戰＋1 遠程）、小兵交戰、12 座防禦塔雷射與仇恨、主堡勝負判定。
 * （在團隊殲滅戰 team_deathmatch 模式下自動靜默，不生成塔、主堡與小兵）
 */
export class LaneSystem {
  public readonly group = new THREE.Group();
  public readonly towers: Tower[] = [];
  public readonly cores: Partial<Record<Team, Core>> = {};
  public readonly minions: Minion[] = [];

  public readonly waveInterval = 25.0;
  public waveTimer = 3.0; // 開局 3 秒後立刻派出第一波三路兵線
  public waveCount = 0;
  public minionTier: MinionTier = 1;
  private matchClock = 0;

  private readonly arena: ArenaDefinition;
  private nextMinionId = 1;
  private readonly maxMinionsPerTeam = 36;

  constructor(arena: ArenaDefinition) {
    this.arena = arena;

    // 1. 建立 12 座可破壞防禦塔並綁定外塔 -> 內塔保護相依
    for (const spec of arena.towers) {
      const tower = new Tower(spec);
      this.towers.push(tower);
      this.group.add(tower.mesh);
    }

    for (const inner of this.towers) {
      if (inner.tier === 'inner') {
        const outer = this.towers.find(
          (t) => t.team === inner.team && t.lane === inner.lane && t.tier === 'outer'
        );
        inner.outerDependency = outer ?? null;
      }
    }

    // 2. 建立藍紅雙主堡並綁定內塔保護（團隊殲滅模式無主堡）
    const blueCoreSpec = arena.cores.find((c) => c.team === 'blue');
    const redCoreSpec = arena.cores.find((c) => c.team === 'red');
    if (blueCoreSpec) {
      const blueCore = new Core(blueCoreSpec);
      blueCore.innerTowers = this.towers.filter((t) => t.team === 'blue' && t.tier === 'inner');
      this.cores.blue = blueCore;
      this.group.add(blueCore.mesh);
    }
    if (redCoreSpec) {
      const redCore = new Core(redCoreSpec);
      redCore.innerTowers = this.towers.filter((t) => t.team === 'red' && t.tier === 'inner');
      this.cores.red = redCore;
      this.group.add(redCore.mesh);
    }
  }

  public getAllCoreTargets(): Core[] {
    const list: Core[] = [];
    if (this.cores.blue) list.push(this.cores.blue);
    if (this.cores.red) list.push(this.cores.red);
    return list;
  }

  public reset(world: CollisionWorld): void {
    // 清除場上所有小兵
    for (const m of this.minions) {
      this.group.remove(m.mesh);
      m.dispose();
    }
    this.minions.length = 0;

    // 重置 12 座防禦塔與碰撞箱
    for (const t of this.towers) {
      t.reset();
      world.setBoxActive(t.colliderId, true);
    }
    this.cores.blue?.reset();
    this.cores.red?.reset();

    this.waveTimer = 3.0;
    this.waveCount = 0;
    this.minionTier = 1;
    this.matchClock = 0;
  }

  /**
   * 通知所有己方防禦塔：某敵方英雄傷害了己方英雄 -> 若在塔射程內立刻轉火！
   */
  public notifyHeroDamagedByHero(attacker: CombatTarget, victim: CombatTarget): void {
    if (attacker.targetKind !== 'hero' || victim.targetKind !== 'hero') return;
    if (attacker.team === victim.team) return;

    for (const tower of this.towers) {
      if (tower.alive && tower.team === victim.team) {
        tower.notifyFriendlyHeroDamaged(attacker);
      }
    }
  }

  public update(
    dt: number,
    elapsedSec: number,
    world: CollisionWorld,
    baseTargets: CombatTarget[],
    playerId: string,
    playerTeam: Team,
    vfx: VfxManager
  ): LaneStepEvents {
    const events: LaneStepEvents = {
      minionShots: [],
      floatingTexts: [],
      playerDamageSources: [],
      playerMinionKills: 0,
      playerTowerKills: 0,
      towerTargetingPlayer: false,
      winner: null,
    };

    // 非三路推塔模式（團隊戰鬥、殲滅模式、推進模式）：不生成小兵、防禦塔與主堡！
    if (this.arena.mode !== 'push_3lane') {
      return events;
    }

    // 0. 隨對局時間推進小兵進化階段（2:00 進化 Lv.2 精銳小兵，4:30 進化 Lv.3 超級攻城小兵）
    this.matchClock += dt;
    const nextTier: MinionTier =
      this.matchClock >= 270 ? 3 : this.matchClock >= 120 ? 2 : 1;
    if (nextTier > this.minionTier) {
      this.minionTier = nextTier;
    }

    // 1. 定時出兵（開局 3 秒後第一波，之後每 25 秒一波）
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.waveTimer = this.waveInterval;
      this.waveCount += 1;
      this.spawnAllLanesWave();
    }

    const allTargets: CombatTarget[] = [
      ...baseTargets,
      ...this.minions,
      ...this.towers,
      ...this.getAllCoreTargets(),
    ];

    // 2. 更新小兵移動、索敵與交戰
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      if (!m.alive) {
        if (m.lastDamagedById === playerId && m.team !== playerTeam) {
          events.playerMinionKills += 1;
        }
        vfx.spawnImpactBurst(
          { x: m.position.x, y: m.position.y + 0.7, z: m.position.z },
          m.team === 'blue' ? 0x38bdf8 : 0xf87171,
          0.42
        );
        this.group.remove(m.mesh);
        m.dispose();
        this.minions.splice(i, 1);
        continue;
      }

      const res = m.update(dt, world, allTargets, this.minions);
      if (res.rangedShot) {
        events.minionShots.push(res.rangedShot);
      } else if (res.meleeHit) {
        const dealt = res.meleeHit.target.takeDamage(res.meleeHit.damage, m.id);
        if (dealt > 0 && res.meleeHit.target.id === playerId) {
          events.playerDamageSources.push({ ...m.position });
          events.floatingTexts.push({
            position: {
              x: res.meleeHit.target.position.x,
              y: res.meleeHit.target.position.y + 1.8,
              z: res.meleeHit.target.position.z,
            },
            text: `-${dealt}`,
            kind: 'damage',
          });
        }
      }
    }

    // 3. 更新 12 座防禦塔（雷射攻擊、仇恨鎖定、毀滅坍塌）
    for (const tower of this.towers) {
      if (!tower.alive) continue;
      const atk = tower.update(dt, elapsedSec, allTargets, playerId);
      if (tower.currentTargetId === playerId && tower.team !== playerTeam) {
        events.towerTargetingPlayer = true;
      }
      if (atk) {
        const hitPos: Vec3 = {
          x: atk.target.position.x,
          y: atk.target.position.y + Math.min(1.3, atk.target.height * 0.55),
          z: atk.target.position.z,
        };
        vfx.spawnBeam(atk.origin, hitPos, atk.color, 0.14, 0.22);
        vfx.spawnImpactBurst(hitPos, atk.color, 0.6);

        const dealt = atk.target.takeDamage(atk.damage, tower.id);
        if (dealt > 0 && atk.target.id === playerId) {
          events.playerDamageSources.push({ ...tower.position });
          events.floatingTexts.push({
            position: { x: hitPos.x, y: hitPos.y + 0.4, z: hitPos.z },
            text: `塔傷 -${dealt}`,
            kind: 'crit',
          });
        }
      }
    }

    // 4. 更新雙主堡並檢查勝負
    this.cores.blue?.update(dt, elapsedSec);
    this.cores.red?.update(dt, elapsedSec);

    if (this.cores.red && !this.cores.red.alive) {
      vfx.spawnShockwave(this.cores.red.position, 16, 0x38bdf8, 1.0, 12);
      events.winner = 'blue';
    } else if (this.cores.blue && !this.cores.blue.alive) {
      vfx.spawnShockwave(this.cores.blue.position, 16, 0xef4444, 1.0, 12);
      events.winner = 'red';
    }

    return events;
  }

  public getRemainingTowerCount(team: Team): number {
    return this.towers.filter((t) => t.team === team && t.alive).length;
  }

  private spawnAllLanesWave(): void {
    const lanes: LaneId[] = ['top', 'mid', 'bot'];
    const teams: Team[] = ['blue', 'red'];
    const composition: MinionType[] = ['melee', 'melee', 'ranged'];

    for (const team of teams) {
      const currentCount = this.minions.filter((m) => m.team === team && m.alive).length;
      if (currentCount >= this.maxMinionsPerTeam) continue;

      for (const lane of lanes) {
        const basePath = this.arena.laneWaypoints[lane];
        const path = team === 'blue' ? basePath : [...basePath].reverse();
        const start = path[0];
        const next = path[1];
        const dx = next.x - start.x;
        const dz = next.z - start.z;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const dirX = dx / len;
        const dirZ = dz / len;
        const perpX = -dirZ;
        const perpZ = dirX;

        composition.forEach((mType, idx) => {
          const lateral = (idx - 1) * 1.4;
          const stagger = idx === 2 ? -2.2 : 0;
          const spawnPos: Vec3 = {
            x: start.x + dirX * stagger + perpX * lateral,
            y: 0,
            z: start.z + dirZ * stagger + perpZ * lateral,
          };
          const minion = new Minion(
            `minion-${team}-${lane}-${this.nextMinionId++}`,
            team,
            lane,
            mType,
            this.minionTier,
            spawnPos,
            path
          );
          this.minions.push(minion);
          this.group.add(minion.mesh);
        });
      }
    }
  }
}

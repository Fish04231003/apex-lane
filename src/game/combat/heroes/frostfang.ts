import { Hero } from '../../../entities/Hero';
import { CombatTarget } from '../../types/HeroTypes';
import { HeroSkillContext } from '../CombatContext';

/**
 * 9. 霜牙 (Frostfang) — 反握冰短匕首＋投擲標記飛刀＋冰凍瞬移背刺＋極寒刺骨（4s 扣血緩速→冰凍）
 */
export function updateFrostfang(ctx: HeroSkillContext): void {
  const { hero, cmd, aimRay, isLocal, targets, world, vfx, audio, allHeroes } = ctx;
  const dmgMult = hero.getDamageMultiplier();

  // 左鍵：反握冰短匕首高速近戰連斬
  if (cmd.primary && hero.cdPrimary <= 0) {
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.triggerMeleeSwing();
    ctx.playSound(() => audio.playMeleeSwing(false), 36);

    const range = 4.2;
    vfx.spawnMeleeCleave(hero.position, hero.facingYaw, range, (95 * Math.PI) / 180, 0x67e8f9);

    for (const t of targets) {
      if (!t.alive || t.id === hero.id) continue;
      if (t.targetKind !== 'wall' && t.team === hero.team) continue;
      if (ctx.isMeleeTargetHit(t, range, 100)) {
        ctx.applyDamage(
          t,
          Math.round(54 * dmgMult),
          { x: t.position.x, y: t.position.y + 1.4, z: t.position.z },
          false,
          0x67e8f9
        );
      }
    }
  }

  // 右鍵：投擲冰短匕首（命中造成傷害並在敵方英雄頭頂套上 5 秒冰晶標記！）
  if (cmd.secondary && !hero.prevSecondary && hero.cdSecondary <= 0) {
    hero.cdSecondary = hero.config.skills.secondary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playMeleeSwing(false), 36);
    const muzzle = hero.getWeaponMuzzleWorldPos();
    ctx.spawnProjectile({
      ownerId: hero.id,
      team: hero.team,
      kind: 'ice_dagger',
      origin: muzzle,
      direction: aimRay.direction,
      speed: 54,
      damage: Math.round(62 * dmgMult),
      falloffStart: 22,
      maxRange: 30,
      radius: 0.25,
      maxLifetime: 0.9,
      color: 0x22d3ee,
    });
  }

  // Q：冰封瞬殺（立刻冰凍 34m 內被自己右鍵標記的敵人，並瞬移至其身後！）
  if (cmd.skillQ && !hero.prevQ && hero.cdQ <= 0) {
    let marked: Hero | null = null;
    let bestDist = 34;
    for (const enemy of allHeroes) {
      if (!enemy.alive || enemy.team === hero.team) continue;
      if (enemy.frostMarkOwnerId !== hero.id || enemy.frostMarkTimer <= 0) continue;
      const d = Math.hypot(enemy.position.x - hero.position.x, enemy.position.z - hero.position.z);
      if (d <= bestDist) {
        bestDist = d;
        marked = enemy;
      }
    }

    if (!marked) {
      if (isLocal) {
        ctx.pushFloatingText({
          position: { x: hero.position.x, y: hero.position.y + 2.0, z: hero.position.z },
          text: '需先用右鍵冰刃標記敵人！',
          kind: 'status',
        });
      }
    } else {
      hero.cdQ = hero.config.skills.skillQ.cooldown;
      const startPos = { ...hero.position };
      marked.frostMarkTimer = 0;
      marked.frostMarkOwnerId = null;
      marked.applyFreeze(1.3);

      // 計算目標正後方 1.6m（防卡牆射線修正）
      const tfx = -Math.sin(marked.facingYaw);
      const tfz = -Math.cos(marked.facingYaw);
      const backDir = { x: -tfx, y: 0, z: -tfz };
      const wallCheck = world.raycast(
        { x: marked.position.x, y: marked.position.y + 1.0, z: marked.position.z },
        backDir,
        1.8,
        { filter: 'movement' }
      );
      const backDist = wallCheck ? Math.max(0.5, wallCheck.distance - hero.radius - 0.15) : 1.6;
      hero.position.x = marked.position.x + backDir.x * backDist;
      hero.position.y = marked.position.y;
      hero.position.z = marked.position.z + backDir.z * backDist;
      hero.facingYaw = marked.facingYaw;

      vfx.spawnChainBolt(
        { x: startPos.x, y: startPos.y + 1.3, z: startPos.z },
        { x: hero.position.x, y: hero.position.y + 1.3, z: hero.position.z },
        0x67e8f9
      );
      vfx.spawnShockwave(marked.position, 3.2, 0x22d3ee, 0.45);
      ctx.playSound(() => audio.playMagicCast(), 42);
      if (isLocal) {
        ctx.pushFloatingText({
          position: { x: marked.position.x, y: marked.position.y + 2.2, z: marked.position.z },
          text: '❄ 冰封背刺！',
          kind: 'crit',
        });
      }
    }
  }

  // E：極寒刺骨（超近距 3.4m 突刺；命中後每秒持續扣血＋逐漸緩速，4 秒滿後冰凍 2.2s 且不再扣血！）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0) {
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.triggerMeleeSwing();
    hero.triggerUltimateFx('❄ 極寒刺骨 FATAL FROSTSTAB', 2.0);
    vfx.spawnMeleeCleave(hero.position, hero.facingYaw, 3.5, (80 * Math.PI) / 180, 0x22d3ee);
    ctx.playSound(() => audio.playUltimateActivate(), 72);

    let bestTarget: CombatTarget | null = null;
    let bestDist = 4.2;

    for (const t of targets) {
      if (!t.alive || t.id === hero.id) continue;
      if (t.targetKind !== 'wall' && t.team === hero.team) continue;
      if (!ctx.isMeleeTargetHit(t, 3.6, 92)) continue;
      const dist = Math.hypot(t.position.x - hero.position.x, t.position.z - hero.position.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestTarget = t;
      }
    }

    if (bestTarget) {
      const dealt = ctx.applyDamage(
        bestTarget,
        Math.round(65 * dmgMult),
        { x: bestTarget.position.x, y: bestTarget.position.y + 1.4, z: bestTarget.position.z },
        true,
        0x22d3ee,
        ' ❄ 寒毒侵蝕'
      );
      if (dealt > 0 && bestTarget instanceof Hero && bestTarget.alive) {
        bestTarget.frostCurseTimer = 4.0;
        bestTarget.frostCurseTickTimer = 1.0;
        bestTarget.frostCurseOwnerId = hero.id;
      }
    }
  }
}

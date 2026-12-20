import { Hero } from '../../../entities/Hero';
import { dotVec3, subVec3, Vec3 } from '../../types/Team';
import { HeroSkillContext } from '../CombatContext';

/**
 * 5. 晨光 (Dawnlight) — 60FPS 連續聖光牽引光束＋瞬間湧注大補＋純淨聖域＋黎明恩澤群體回血
 */
export function updateDawnlight(ctx: HeroSkillContext): void {
  const { dt, hero, cmd, aimRay, isLocal, world, vfx, audio, playerId, allHeroes } = ctx;
  const dmgMult = hero.getDamageMultiplier();

  // 尋找準星方向 24m 內最靠近準星的 1 名存活友方英雄（純治療奶媽！）
  const findBestAlly = (): Hero | null => {
    const eyeOrigin: Vec3 = { x: hero.position.x, y: hero.position.y + 1.6, z: hero.position.z };
    const minCos = Math.cos((42 * Math.PI) / 180);
    let best: Hero | null = null;
    let bestScore = -Infinity;
    for (const ally of allHeroes) {
      if (!ally.alive || ally.team !== hero.team || ally.id === hero.id) continue;
      const pt: Vec3 = { x: ally.position.x, y: ally.position.y + 1.3, z: ally.position.z };
      const delta = subVec3(pt, eyeOrigin);
      const dist = Math.hypot(delta.x, delta.y, delta.z);
      if (dist > 24 || dist < 0.3) continue;
      const align = dotVec3(
        { x: delta.x / dist, y: delta.y / dist, z: delta.z / dist },
        aimRay.direction
      );
      if (align < minCos) continue;
      if (!world.hasLineOfSight(eyeOrigin, pt)) continue;
      const hurtPriority = ally.hp < ally.maxHp ? 0.6 : 0;
      const score = align * 2.5 - dist / 24 + hurtPriority;
      if (score > bestScore) {
        bestScore = score;
        best = ally;
      }
    }
    return best;
  };

  // Q：純淨聖域（按住預覽，放開於地面展開 5 秒金色聖域；完全移除對敵人傷害，純友軍治療！）
  if (cmd.skillQ && hero.cdQ <= 0) {
    hero.dawnAimingQ = true;
    if (isLocal) {
      const previewPt = ctx.computeGroundTargetPoint(22);
      vfx.setGroundPreview(true, previewPt, 5.4, 0xfbbf24, true);
    }
  } else {
    if (isLocal) vfx.setGroundPreview(false);
    if (hero.dawnAimingQ) {
      const targetPt = ctx.computeGroundTargetPoint(22);
      hero.dawnAimingQ = false;
      hero.cdQ = hero.config.skills.skillQ.cooldown;
      hero.triggerRecoil();
      ctx.playSound(() => audio.playHealChime(), 36);
      vfx.spawnPersistentZone(targetPt, 5.4, 0xfbbf24, 5.0);
      ctx.addZone({
        kind: 'sanctuary',
        ownerId: hero.id,
        team: hero.team,
        center: { ...targetPt },
        radius: 5.4,
        remaining: 5.0,
        tickTimer: 0.1,
      });
    }
  }

  // 左鍵：聖光牽引光束（真正連續拉著一條平滑發光牽線，由 GameState 每幀 60FPS 連續渲染！）
  const beamAlly = cmd.primary ? findBestAlly() : null;
  hero.healBeamTargetId = beamAlly ? beamAlly.id : null;
  if (beamAlly) {
    const healPerSec = 115 * dmgMult;
    const healed = beamAlly.heal(healPerSec * dt);
    if (healed > 0) {
      hero.healingDone += healed;
      beamAlly.recordHelper(hero.id);
    }
    if (hero.cdPrimary <= 0) {
      hero.cdPrimary = 0.42;
      const allyMid: Vec3 = { x: beamAlly.position.x, y: beamAlly.position.y + 1.35, z: beamAlly.position.z };
      vfx.spawnImpactBurst(allyMid, 0x4ade80, 0.25);
      if (healed > 0 && isLocal) {
        ctx.triggerLocalHitMarker(0.12);
      }
    }
  }

  // 右鍵：聖光湧注（立刻為目前牽引目標或準星最近友軍爆發回一大口血 +240 HP！）
  if (cmd.secondary && !hero.prevSecondary && hero.cdSecondary <= 0) {
    const targetAlly =
      (hero.healBeamTargetId
        ? allHeroes.find((h) => h.id === hero.healBeamTargetId && h.alive) ?? null
        : null) ??
      findBestAlly() ??
      hero;
    hero.cdSecondary = hero.config.skills.secondary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playHealChime(), 36);
    const burstHeal = Math.round(240 * dmgMult);
    const healed = targetAlly.heal(burstHeal);
    if (healed > 0) {
      hero.healingDone += healed;
      targetAlly.recordHelper(hero.id);
    }
    const tPos: Vec3 = {
      x: targetAlly.position.x,
      y: targetAlly.position.y + 1.35,
      z: targetAlly.position.z,
    };
    if (targetAlly.id !== hero.id) {
      vfx.spawnBeam(hero.getWeaponMuzzleWorldPos(), tPos, 0xfde047, 0.11, 0.28);
    }
    vfx.spawnShockwave(targetAlly.position, 3.2, 0x4ade80, 0.45, 2.2);
    if (healed > 0 && (isLocal || targetAlly.id === playerId)) {
      ctx.pushFloatingText({
        position: { x: targetAlly.position.x, y: targetAlly.position.y + 2.1, z: targetAlly.position.z },
        text: `+${healed} 聖光大補！`,
        kind: 'heal',
      });
    } else if (healed > 0 && (hero.isHuman || targetAlly.isHuman)) {
      const rec = hero.isHuman && hero.id !== playerId ? hero.id : targetAlly.id;
      ctx.pushNetFeedback({
        recipientId: rec,
        kind: 'heal',
        text: `+${healed} 聖光大補！`,
        pos: { x: targetAlly.position.x, y: targetAlly.position.y + 2.1, z: targetAlly.position.z },
      });
    }
  }

  // E 大招：黎明恩澤（對自身 14m 半徑內所有隊友套上持續 6 秒、每秒 +70 HP 的持續回血 Buff 狀態！）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0) {
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.triggerRecoil();
    hero.triggerUltimateFx('☀ 黎明恩澤 DAWNBREAK BLESSING', 6.0);
    ctx.playSound(() => audio.playUltimateActivate(), 74);
    vfx.spawnShockwave(hero.position, 14.0, 0xfde047, 0.75, 4.0);

    for (const ally of allHeroes) {
      if (!ally.alive || ally.team !== hero.team) continue;
      const d = Math.hypot(ally.position.x - hero.position.x, ally.position.z - hero.position.z);
      if (d <= 14.0) {
        ally.applyHotHeal(70 * dmgMult, 6.0, hero);
        ally.applySpeedBuff(2.0);
        ally.recordHelper(hero.id);
        vfx.spawnImpactBurst(
          { x: ally.position.x, y: ally.position.y + 1.5, z: ally.position.z },
          0x4ade80,
          0.6
        );
        if (isLocal || ally.id === playerId) {
          ctx.pushFloatingText({
            position: { x: ally.position.x, y: ally.position.y + 2.2, z: ally.position.z },
            text: '☀ 黎明持續回血 (6s)',
            kind: 'heal',
          });
        }
      }
    }
  }
}

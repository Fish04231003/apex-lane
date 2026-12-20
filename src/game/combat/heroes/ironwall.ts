import { HeroSkillContext } from '../CombatContext';

/**
 * 2. 鐵壁 (Ironwall) — 重鎚揮擊＋正面全向能量盾＋無畏衝鋒＋裂地重擊
 */
export function updateIronwall(ctx: HeroSkillContext): void {
  const { dt, hero, cmd, targets, vfx, audio } = ctx;
  const dmgMult = hero.getDamageMultiplier();
  const canShield =
    hero.shieldHp > 0 &&
    hero.shieldBrokenTimer <= 0 &&
    hero.chargeTimer <= 0 &&
    !hero.slamPending;
  const wantShield = cmd.secondary && canShield;
  if (hero.shieldActive && !wantShield) {
    hero.shieldRegenDelay = 2.0;
  }
  hero.shieldActive = wantShield;

  if (
    cmd.primary &&
    !hero.shieldActive &&
    hero.chargeTimer <= 0 &&
    !hero.slamPending &&
    hero.cdPrimary <= 0
  ) {
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.triggerMeleeSwing();
    ctx.playSound(() => audio.playMeleeSwing(true), 36);

    const range = 5.0;
    vfx.spawnMeleeCleave(
      hero.position,
      hero.facingYaw,
      range,
      (120 * Math.PI) / 180,
      hero.team === 'blue' ? 0x60a5fa : 0xf87171
    );

    for (const target of targets) {
      if (!target.alive || (target.team === hero.team && target.targetKind !== 'wall') || target.id === hero.id) {
        continue;
      }
      if (ctx.isMeleeTargetHit(target, range, 120)) {
        ctx.applyDamage(
          target,
          Math.round(46 * dmgMult),
          { x: target.position.x, y: target.position.y + 1.5, z: target.position.z },
          false,
          0x93c5fd
        );
      }
    }
  }

  if (cmd.skillQ && !hero.prevQ && hero.cdQ <= 0 && !hero.slamPending) {
    hero.startTankCharge(cmd.aimYaw);
    hero.cdQ = hero.config.skills.skillQ.cooldown;
    vfx.spawnShockwave(hero.position, 2.5, 0x60a5fa, 0.3);
    ctx.playSound(() => audio.playMeleeSwing(true), 36);
  }

  if (hero.chargeTimer > 0) {
    const fx = -Math.sin(hero.facingYaw);
    const fz = -Math.cos(hero.facingYaw);
    for (const target of targets) {
      if (!target.alive || target.team === hero.team || hero.chargeHitIds.has(target.id)) continue;
      const dx = target.position.x - hero.position.x;
      const dz = target.position.z - hero.position.z;
      const dy = Math.abs(target.position.y - hero.position.y);
      if (Math.hypot(dx, dz) <= hero.radius + target.radius + 1.2 && dy <= 2.4) {
        hero.chargeHitIds.add(target.id);
        const dealt = ctx.applyDamage(
          target,
          Math.round(60 * dmgMult),
          { x: target.position.x, y: target.position.y + 1.5, z: target.position.z },
          true,
          0x60a5fa,
          ' 擊退'
        );
        if (dealt > 0) {
          target.applyKnockback({ x: fx * 13, y: 4.2, z: fz * 13 });
        }
      }
    }
  }

  if (cmd.skillE && !hero.prevE && hero.cdE <= 0 && hero.chargeTimer <= 0) {
    hero.startTankSlam();
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.triggerUltimateFx('💥 裂地重擊 EARTHSHATTER', 1.8);
    ctx.playSound(() => audio.playUltimateActivate(), 74);
  }

  if (hero.slamPending) {
    hero.slamTimer -= dt;
    if (hero.slamTimer <= 0 || (hero.grounded && hero.slamTimer < 0.25)) {
      hero.slamPending = false;
      const slamRadius = 7.6;
      vfx.spawnShockwave(hero.position, slamRadius, 0xfacc15, 0.6, 3.0);

      for (const target of targets) {
        if (!target.alive || target.team === hero.team || target.id === hero.id) continue;
        const dist = Math.hypot(
          target.position.x - hero.position.x,
          target.position.z - hero.position.z
        );
        const dy = Math.abs(target.position.y - hero.position.y);
        if (dist <= slamRadius + target.radius && dy <= 3.0) {
          const dealt = ctx.applyDamage(
            target,
            Math.round(85 * dmgMult),
            { x: target.position.x, y: target.position.y + 1.7, z: target.position.z },
            true,
            0xfacc15,
            ' 暈眩 1.5s'
          );
          if (dealt > 0) {
            target.applyStun(1.5);
            target.applyKnockback({ x: 0, y: 3.5, z: 0 });
          }
        }
      }
    }
  }
}

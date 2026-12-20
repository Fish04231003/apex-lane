import { HeroSkillContext } from '../CombatContext';

/**
 * 4. 影刃 (Shadowblade) — 隱形潛行＋暗影突襲＋破隱暴擊連斬＋8 秒影分身回溯免死
 */
export function updateShadowblade(ctx: HeroSkillContext): void {
  const { hero, cmd, isLocal, targets, vfx, audio } = ctx;
  const dmgMult = hero.getDamageMultiplier();

  if (cmd.skillQ && !hero.prevQ && hero.cdQ <= 0) {
    hero.stealthTimer = 3.5;
    hero.cdQ = hero.config.skills.skillQ.cooldown;
    vfx.spawnShockwave(hero.position, 2.2, 0xfb7185, 0.35);
    ctx.playSound(() => audio.playMagicCast(), 34);
  }

  if (cmd.secondary && !hero.prevSecondary && hero.cdSecondary <= 0) {
    hero.startShadowDash(cmd.aimYaw);
    hero.cdSecondary = hero.config.skills.secondary.cooldown;
    vfx.spawnMeleeCleave(hero.position, hero.facingYaw, 4.2, (70 * Math.PI) / 180, 0xfb7185);
    ctx.playSound(() => audio.playMeleeSwing(false), 34);
  }

  if (hero.shadowDashTimer > 0) {
    for (const target of targets) {
      if (!target.alive || target.team === hero.team || hero.shadowDashHitIds.has(target.id)) {
        continue;
      }
      const dist = Math.hypot(
        target.position.x - hero.position.x,
        target.position.z - hero.position.z
      );
      const dy = Math.abs(target.position.y - hero.position.y);
      if (dist <= hero.radius + target.radius + 1.5 && dy <= 2.3) {
        hero.shadowDashHitIds.add(target.id);
        const isAmbush = hero.stealthTimer > 0;
        if (isAmbush) hero.stealthTimer = 0;
        const dmg = Math.round((isAmbush ? 140 * 1.7 : 140) * dmgMult);
        const dealt = ctx.applyDamage(
          target,
          dmg,
          { x: target.position.x, y: target.position.y + 1.4, z: target.position.z },
          true,
          0xfb7185,
          isAmbush ? ' 破隱暴擊' : ' 突襲'
        );
        if (dealt > 0) {
          target.applySlow(1.8, 0.55);
        }
      }
    }
  }

  if (cmd.primary && hero.cdPrimary <= 0 && hero.shadowDashTimer <= 0) {
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.triggerMeleeSwing();
    ctx.playSound(() => audio.playMeleeSwing(false), 34);

    const range = 4.4;
    vfx.spawnMeleeCleave(hero.position, hero.facingYaw, range, (95 * Math.PI) / 180, 0xfb7185);

    let brokeStealth = false;
    const isAmbush = hero.stealthTimer > 0;

    for (const target of targets) {
      if (!target.alive || (target.team === hero.team && target.targetKind !== 'wall') || target.id === hero.id) {
        continue;
      }
      if (ctx.isMeleeTargetHit(target, range, 100)) {
        const dmg = Math.round((isAmbush ? 68 * 1.7 : 68) * dmgMult);
        const dealt = ctx.applyDamage(
          target,
          dmg,
          { x: target.position.x, y: target.position.y + 1.4, z: target.position.z },
          isAmbush,
          0xfb7185,
          isAmbush ? ' 破隱' : ''
        );
        if (dealt > 0) brokeStealth = true;
      }
    }
    if (brokeStealth && hero.stealthTimer > 0) hero.stealthTimer = 0;
  }

  // E 大招：影分身回溯（原地留下 8 秒分身影像並記錄當時血量；期間本體若死亡立即瞬移回分身並讀回當時血量！）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0) {
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.shadowClonePos = { ...hero.position };
    hero.shadowCloneHp = Math.max(Math.round(hero.maxHp * 0.35), hero.hp);
    hero.shadowCloneTimer = 8.0;
    hero.applySpeedBuff(2.2);
    hero.triggerUltimateFx('👤 影分身回溯 SHADOW RECALL (8s)', 8.0);
    ctx.playSound(() => audio.playUltimateActivate(), 72);
    if (isLocal) {
      ctx.pushFloatingText({
        position: { x: hero.position.x, y: hero.position.y + 2.1, z: hero.position.z },
        text: `影分身部署（記錄 HP ${hero.shadowCloneHp}）`,
        kind: 'status',
      });
    }
    vfx.spawnPersistentZone(hero.position, 1.5, 0xfb7185, 8.0);
    vfx.spawnShockwave(hero.position, 3.6, 0xf43f5e, 0.45, 2.5);
  }
}

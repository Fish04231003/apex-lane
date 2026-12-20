import { HeroSkillContext } from '../CombatContext';

/**
 * 10. 律動 (Pulse) — 近距扇形音樂波動（零傷純輔助）＋共振音樂護盾＋升起音浪＋狂響免控音場
 */
export function updatePulse(ctx: HeroSkillContext): void {
  const { dt, hero, cmd, isLocal, targets, vfx, audio, playerId, allHeroes } = ctx;
  const dmgMult = hero.getDamageMultiplier();

  // 左鍵：近距扇形音樂波動（10.5m 110° 扇形，掃到敵人不扣血！命中隊友賦予 3.5s 加速＋持續回血音樂 BUFF）
  if (cmd.primary && hero.cdPrimary <= 0) {
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playSonicPulse(), 42);
    const range = 10.5;
    const arcRad = (110 * Math.PI) / 180;
    const minCos = Math.cos(arcRad / 2);
    const fx = -Math.sin(hero.facingYaw);
    const fz = -Math.cos(hero.facingYaw);
    vfx.spawnMusicFanWave(hero.position, hero.facingYaw, range);

    for (const ally of allHeroes) {
      if (!ally.alive || ally.team !== hero.team || ally.id === hero.id) continue;
      const dx = ally.position.x - hero.position.x;
      const dz = ally.position.z - hero.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + ally.radius || Math.abs(ally.position.y - hero.position.y) > 3.2) continue;
      const align = dist > 0.05 ? (dx / dist) * fx + (dz / dist) * fz : 1;
      if (align >= minCos || dist < 2.2) {
        ally.musicBuffTimer = 3.5;
        ally.applySpeedBuff(3.5);
        ally.applyHotHeal(32 * dmgMult, 3.5, hero);
        ally.recordHelper(hero.id);
        vfx.spawnImpactBurst(
          { x: ally.position.x, y: ally.position.y + 1.5, z: ally.position.z },
          0x4ade80,
          0.4
        );
        if (isLocal || ally.id === playerId) {
          ctx.pushFloatingText({
            position: { x: ally.position.x, y: ally.position.y + 2.0, z: ally.position.z },
            text: '♪ 音樂加速・回血',
            kind: 'heal',
          });
        }
      }
    }
  }

  // 右鍵：共振音樂護盾（效果不變：14m 內隊友＋自己獲得 +180 臨時護盾＋3s 加速，強化多層音樂波動感！）
  if (cmd.secondary && !hero.prevSecondary && hero.cdSecondary <= 0) {
    hero.cdSecondary = hero.config.skills.secondary.cooldown;
    hero.triggerRecoil();
    vfx.spawnShockwave(hero.position, 14.0, 0x4ade80, 0.58, 3.0);
    vfx.spawnShockwave(hero.position, 9.5, 0x38bdf8, 0.44, 2.2);
    vfx.spawnShockwave(hero.position, 5.5, 0xfde047, 0.34, 1.5);
    ctx.playSound(() => audio.playHealChime(), 40);

    for (const ally of allHeroes) {
      if (!ally.alive || ally.team !== hero.team) continue;
      const d = Math.hypot(ally.position.x - hero.position.x, ally.position.z - hero.position.z);
      if (d <= 14.0) {
        ally.addTempShield(180, 3.5);
        ally.applySpeedBuff(3.0);
        ally.musicBuffTimer = Math.max(ally.musicBuffTimer, 3.0);
        ally.recordHelper(hero.id);
        if (isLocal || ally.id === playerId) {
          ctx.pushFloatingText({
            position: { x: ally.position.x, y: ally.position.y + 2.1, z: ally.position.z },
            text: '+180 音樂護盾 · 加速',
            kind: 'shield',
          });
        }
      }
    }
  }

  // Q：升起立體音浪（從地上逐漸升高向前推進，效果不變：前方 9.5m 擊退＋暈眩 0.8s 保排！）
  if (cmd.skillQ && !hero.prevQ && hero.cdQ <= 0) {
    hero.cdQ = hero.config.skills.skillQ.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playSonicPulse(), 42);
    const fx = -Math.sin(hero.facingYaw);
    const fz = -Math.cos(hero.facingYaw);
    vfx.spawnRisingSoundWave(hero.position, hero.facingYaw, 9.5, 0x4ade80);
    const minCos = Math.cos((55 * Math.PI) / 180);

    for (const t of targets) {
      if (!t.alive || t.id === hero.id) continue;
      if (t.targetKind !== 'wall' && t.team === hero.team) continue;
      const dx = t.position.x - hero.position.x;
      const dz = t.position.z - hero.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 9.5 + t.radius) continue;
      const dirX = dist > 0.01 ? dx / dist : fx;
      const dirZ = dist > 0.01 ? dz / dist : fz;
      if (dirX * fx + dirZ * fz >= minCos || dist < 3.0) {
        const dealt = ctx.applyDamage(
          t,
          Math.round(58 * dmgMult),
          { x: t.position.x, y: t.position.y + 1.5, z: t.position.z },
          true,
          0x4ade80,
          ' 音浪震退'
        );
        if (dealt > 0) {
          t.applyStun(0.8);
          t.applyKnockback({ x: dirX * 15, y: 4.5, z: dirZ * 15 });
        }
      }
    }
  }

  // E：狂響免控音場（身邊持續環繞音波＋頭頂跳動音符；13m 內友軍獲得音樂 BUFF 與免疫控制！）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0) {
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.pulseFieldTimer = 5.0;
    hero.pulseFieldTickTimer = 0.02;
    hero.triggerUltimateFx('🎵 狂響免控音場 UNSTOPPABLE BEAT', 5.0);
    vfx.spawnShockwave(hero.position, 13.0, 0x4ade80, 0.65, 3.8);
    vfx.spawnShockwave(hero.position, 8.5, 0xfde047, 0.45, 2.5);
    ctx.playSound(() => audio.playUltimateActivate(), 74);
  }

  if (hero.pulseFieldTimer > 0) {
    hero.pulseFieldTimer -= dt;
    hero.pulseFieldTickTimer -= dt;
    if (hero.pulseFieldTickTimer <= 0) {
      hero.pulseFieldTickTimer = 0.45;
      vfx.spawnShockwave(hero.position, 13.0, 0x4ade80, 0.35, 1.8);
      vfx.spawnShockwave(hero.position, 7.2, 0xfde047, 0.28, 1.2);
      for (const ally of allHeroes) {
        if (!ally.alive || ally.team !== hero.team) continue;
        const d = Math.hypot(ally.position.x - hero.position.x, ally.position.z - hero.position.z);
        if (d <= 13.0) {
          const wasImmune = ally.ccImmuneTimer > 0.2;
          ally.applyCcImmune(1.0);
          ally.musicBuffTimer = Math.max(ally.musicBuffTimer, 2.0);
          ally.applySpeedBuff(2.0);
          ally.applyHotHeal(36 * dmgMult, 1.2, hero);
          ally.recordHelper(hero.id);
          if (!wasImmune && (isLocal || ally.id === playerId)) {
            ctx.pushFloatingText({
              position: { x: ally.position.x, y: ally.position.y + 2.2, z: ally.position.z },
              text: '🎵 免疫控制・音樂 BUFF',
              kind: 'heal',
            });
          }
        }
      }
    }
  }
}

import { clamp, normalizeVec3, Vec3 } from '../../types/Team';
import { HeroSkillContext } from '../CombatContext';

/**
 * 7. 泰坦 (Titan) — 重裝機甲拳頭＋巨石投擲暈眩＋可破壞石頭牆壁＋蓄力大地重擊
 */
export function updateTitan(ctx: HeroSkillContext): void {
  const { dt, hero, cmd, aimRay, targets, arena, vfx, audio } = ctx;
  const dmgMult = hero.getDamageMultiplier();
  hero.shieldActive = false;

  // E 大招蓄力結算：0.85 秒蓄力完畢重敲地板，8.5m 震飛＋暈眩 1.7s＋少量傷害！
  if (hero.titanSlamChargeTimer > 0) {
    hero.titanSlamChargeTimer -= dt;
    if (hero.titanSlamChargeTimer <= 0) {
      hero.titanSlamChargeTimer = 0;
      const slamRadius = 8.5;
      vfx.spawnShockwave(hero.position, slamRadius, 0x2dd4bf, 0.72, 4.6);
      vfx.spawnImpactBurst(hero.position, 0xfde047, 1.1);
      ctx.playSound(() => audio.playMeleeSwing(true), 42);

      for (const target of targets) {
        if (!target.alive || target.id === hero.id) continue;
        if (target.targetKind !== 'wall' && target.team === hero.team) continue;
        const dx = target.position.x - hero.position.x;
        const dz = target.position.z - hero.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= slamRadius + target.radius && Math.abs(target.position.y - hero.position.y) <= 3.5) {
          const nx = dist > 0.05 ? dx / dist : 0;
          const nz = dist > 0.05 ? dz / dist : -1;
          const dealt = ctx.applyDamage(
            target,
            Math.round(65 * dmgMult),
            { x: target.position.x, y: target.position.y + 1.5, z: target.position.z },
            true,
            0x2dd4bf,
            ' 震飛暈眩 1.7s'
          );
          if (dealt > 0) {
            target.applyStun(1.7);
            target.applyKnockback({ x: nx * 7.5, y: 7.4, z: nz * 7.5 });
          }
        }
      }
    }
    return;
  }

  // E：蓄力大地重擊（開始 0.85 秒蓄力警示圈）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0) {
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.titanSlamChargeTimer = 0.85;
    hero.triggerUltimateFx('⛰ 蓄力大地重擊 SEISMIC SLAM', 1.5);
    vfx.spawnDelayedRing(hero.position, 8.5, 0x2dd4bf, 0.85);
    ctx.playSound(() => audio.playUltimateActivate(), 74);
    return;
  }

  // Q：踩地立起可破壞石頭牆壁（700 HP、持續 6.5 秒，雙方與小兵皆可打碎！）
  if (cmd.skillQ && !hero.prevQ && hero.cdQ <= 0) {
    hero.cdQ = hero.config.skills.skillQ.cooldown;
    const fx = -Math.sin(hero.facingYaw);
    const fz = -Math.cos(hero.facingYaw);
    const maxX = arena.width / 2 - 4.0;
    const maxZ = arena.length / 2 - 4.0;
    const wallPos: Vec3 = {
      x: clamp(hero.position.x + fx * 3.8, -maxX, maxX),
      y: Math.max(0, hero.position.y),
      z: clamp(hero.position.z + fz * 3.8, -maxZ, maxZ),
    };
    ctx.spawnStoneWall(wallPos, hero.facingYaw);
    vfx.spawnShockwave(wallPos, 4.4, 0x2dd4bf, 0.45, 2.5);
    ctx.playSound(() => audio.playMeleeSwing(true), 42);
  }

  // 右鍵：巨石投擲（舉起巨石丟向前方，直擊暈眩 1.2s 並震飛附近敵人！）
  if (cmd.secondary && !hero.prevSecondary && hero.cdSecondary <= 0) {
    hero.cdSecondary = hero.config.skills.secondary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playMeleeSwing(true), 42);
    const muzzle = hero.getWeaponMuzzleWorldPos();
    const throwDir = normalizeVec3({
      x: aimRay.direction.x,
      y: aimRay.direction.y + 0.14,
      z: aimRay.direction.z,
    });
    ctx.spawnProjectile({
      ownerId: hero.id,
      team: hero.team,
      kind: 'boulder',
      origin: muzzle,
      direction: throwDir,
      speed: 24,
      damage: Math.round(95 * dmgMult),
      falloffStart: 30,
      maxRange: 34,
      radius: 0.52,
      maxLifetime: 2.2,
      color: 0x2dd4bf,
      gravity: 9.5,
    });
  }

  // 左鍵：近戰重裝拳頭重擊
  if (cmd.primary && hero.cdPrimary <= 0) {
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.triggerMeleeSwing();
    ctx.playSound(() => audio.playMeleeSwing(true), 42);

    const range = 4.6;
    vfx.spawnMeleeCleave(hero.position, hero.facingYaw, range, (105 * Math.PI) / 180, 0x2dd4bf);

    for (const target of targets) {
      if (!target.alive || target.id === hero.id) continue;
      if (target.targetKind !== 'wall' && target.team === hero.team) continue;
      if (ctx.isMeleeTargetHit(target, range, 110)) {
        ctx.applyDamage(
          target,
          Math.round(58 * dmgMult),
          { x: target.position.x, y: target.position.y + 1.5, z: target.position.z },
          false,
          0x2dd4bf
        );
      }
    }
  }
}

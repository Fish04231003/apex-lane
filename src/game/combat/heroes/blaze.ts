import { normalizeVec3, Vec3 } from '../../types/Team';
import { HeroSkillContext } from '../CombatContext';

/**
 * 6. 赤焰 (Blaze) — 霰彈＋燃燒彈火海＋爆破手榴彈後躍＋單發重型火箭筒（裝備期間鎖定其他技能）
 */
export function updateBlaze(ctx: HeroSkillContext): void {
  const { hero, cmd, aimRay, targets, vfx, audio } = ctx;
  const dmgMult = hero.getDamageMultiplier();

  // 若已切換為重型火箭筒：裝備期間鎖定右鍵／Q／換彈，僅可按左鍵發射 1 發重型火箭後切回霰彈！
  if (hero.blazeRocketMode) {
    if (cmd.primary && hero.cdPrimary <= 0) {
      hero.blazeRocketMode = false;
      hero.cdE = hero.config.skills.skillE.cooldown;
      hero.cdPrimary = 0.5;
      hero.triggerRecoil();
      ctx.playSound(() => audio.playShotgunBlast(), 62);
      const muzzle = hero.getWeaponMuzzleWorldPos();
      ctx.spawnProjectile({
        ownerId: hero.id,
        team: hero.team,
        kind: 'rocket',
        origin: muzzle,
        direction: aimRay.direction,
        speed: 32,
        damage: Math.round(220 * dmgMult),
        falloffStart: 42,
        maxRange: 54,
        radius: 0.36,
        maxLifetime: 2.2,
        color: 0xf97316,
      });
    }
    return;
  }

  if (cmd.reload && hero.reloadTimer <= 0 && hero.ammo < hero.maxAmmo) {
    hero.reloadTimer = hero.config.reloadDuration ?? 1.35;
  }

  // E：切換重型火箭筒（切出後可發射 1 發超大範圍爆炸火箭；期間鎖定其他技能）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0) {
    hero.blazeRocketMode = true;
    hero.reloadTimer = 0;
    hero.cdPrimary = 0.2;
    hero.triggerUltimateFx('🚀 重型火箭筒 ROCKET LAUNCHER (左鍵發射)', 5.0);
    vfx.spawnShockwave(hero.position, 3.8, 0xf97316, 0.45, 3.0);
    ctx.playSound(() => audio.playUltimateActivate(), 74);
    return;
  }

  // Q：爆破跳躍手榴彈（往前下方丟出手榴彈立刻爆炸，炸傷擊退敵人且自己無傷向後高飛！）
  if (cmd.skillQ && !hero.prevQ && hero.cdQ <= 0) {
    hero.cdQ = hero.config.skills.skillQ.cooldown;
    const fx = -Math.sin(cmd.aimYaw);
    const fz = -Math.cos(cmd.aimYaw);
    const blastPos: Vec3 = {
      x: hero.position.x + fx * 2.6,
      y: Math.max(0.2, hero.position.y + 0.3),
      z: hero.position.z + fz * 2.6,
    };
    vfx.spawnShockwave(blastPos, 4.8, 0xf97316, 0.48, 3.0);
    vfx.spawnImpactBurst(blastPos, 0xfde047, 0.9);
    ctx.playSound(() => audio.playJumpPad(), 44);

    // 對敵人與岩壁造成爆炸傷害＋擊飛（不傷害赤焰自己！）
    for (const t of targets) {
      if (!t.alive || t.id === hero.id) continue;
      if (t.targetKind !== 'wall' && t.team === hero.team) continue;
      const dx = t.position.x - blastPos.x;
      const dz = t.position.z - blastPos.z;
      const d = Math.hypot(dx, dz);
      if (d <= 4.8 + t.radius && Math.abs(t.position.y - blastPos.y) <= 3.5) {
        const nx = d > 0.05 ? dx / d : fx;
        const nz = d > 0.05 ? dz / d : fz;
        const dealt = ctx.applyDamage(
          t,
          Math.round(85 * dmgMult),
          { x: t.position.x, y: t.position.y + 1.4, z: t.position.z },
          true,
          0xf97316,
          ' 爆破',
          blastPos
        );
        if (dealt > 0) {
          t.applyKnockback({ x: nx * 12.5, y: 6.0, z: nz * 12.5 });
        }
      }
    }

    // 自己受到爆炸反作用力向後上方安全飛越！
    hero.velocity.x = -fx * 14.2;
    hero.velocity.y = 11.2;
    hero.velocity.z = -fz * 14.2;
    hero.grounded = false;
  }

  // 右鍵：燃燒彈（拋物線投擲，落地後留下持續 5 秒的地面火海灼燒敵人！）
  if (cmd.secondary && !hero.prevSecondary && hero.cdSecondary <= 0) {
    hero.cdSecondary = hero.config.skills.secondary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playShotgunBlast(), 48);
    const muzzle = hero.getWeaponMuzzleWorldPos();
    const throwDir = normalizeVec3({
      x: aimRay.direction.x,
      y: aimRay.direction.y + 0.18,
      z: aimRay.direction.z,
    });
    ctx.spawnProjectile({
      ownerId: hero.id,
      team: hero.team,
      kind: 'fire_grenade',
      origin: muzzle,
      direction: throwDir,
      speed: 22,
      damage: 0,
      falloffStart: 30,
      maxRange: 34,
      radius: 0.34,
      maxLifetime: 2.5,
      color: 0xf97316,
      gravity: 14,
    });
  }

  // 左鍵：6 顆電漿散彈扇形噴射（不變）
  if (cmd.primary && hero.reloadTimer <= 0 && hero.cdPrimary <= 0 && hero.ammo > 0) {
    hero.triggerRecoil();
    ctx.playSound(() => audio.playShotgunBlast(), 48);
    const rightX = Math.cos(hero.facingYaw);
    const rightZ = -Math.sin(hero.facingYaw);
    const pelletDmg = Math.round(14 * dmgMult);
    const spreads = [
      [-0.075, 0.025],
      [0.075, 0.025],
      [-0.035, -0.025],
      [0.035, -0.025],
      [0, 0.055],
      [0, -0.005],
    ];
    for (const [sx, sy] of spreads) {
      const dir = normalizeVec3({
        x: aimRay.direction.x + rightX * sx,
        y: aimRay.direction.y + sy,
        z: aimRay.direction.z + rightZ * sx,
      });
      ctx.fireHitscan(
        { origin: aimRay.origin, direction: dir },
        {
          damage: pelletDmg,
          piercing: false,
          falloffStart: 8,
          maxRange: 21,
          beamColor: 0xfb923c,
          beamRadius: 0.032,
          beamDuration: 0.09,
          isCrit: false,
        }
      );
    }
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.ammo = Math.max(0, hero.ammo - 1);
    if (hero.ammo === 0) {
      hero.reloadTimer = hero.config.reloadDuration ?? 1.35;
    }
  }
}

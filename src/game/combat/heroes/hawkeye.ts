import { dotVec3, normalizeVec3, subVec3, Vec3 } from '../../types/Team';
import { HeroSkillContext } from '../CombatContext';

/**
 * 1. 鷹眼 (Hawkeye) — 6 發左輪＋快槍六連發＋戰術翻滾＋免控死眼鎖定（專屬西部史詩音效＋目標鎖定提示）
 */
export function updateHawkeye(ctx: HeroSkillContext): void {
  const { dt, hero, cmd, aimRay, isLocal, world, vfx, audio, allHeroes } = ctx;
  const dmgMult = hero.getDamageMultiplier();
  hero.isAimingAds = false;

  // E：死眼鎖定（固定站住 3 秒且全程免疫控制！鎖定視野前方 38m 內敵人，3 秒滿自動拔槍 338 傷重創！）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0 && hero.deadeyeTimer <= 0) {
    hero.deadeyeTimer = 3.0;
    hero.applyCcImmune(3.05);
    hero.deadeyeLockedIds.clear();
    hero.fanHammerActive = false;
    hero.reloadTimer = 0;
    hero.ammo = hero.maxAmmo;
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.triggerUltimateFx('🎯 死眼鎖定 DEADEYE (3.0s · 免控)', 3.0);
    vfx.spawnShockwave(hero.position, 4.2, 0xfacc15, 0.55, 3.6);
    ctx.playSound(() => audio.playDeadeyeActivate(), 85);
  }

  if (hero.deadeyeTimer > 0) {
    hero.deadeyeTimer -= dt;
    hero.applyCcImmune(0.25);
    const prevLocked = new Set(hero.deadeyeLockedIds);
    hero.deadeyeLockedIds.clear();
    const eyeOrigin: Vec3 = {
      x: hero.position.x,
      y: hero.position.y + 1.65,
      z: hero.position.z,
    };
    const minCos = Math.cos((66 * Math.PI) / 180);
    let newlyLocked = false;

    for (const enemy of allHeroes) {
      if (!enemy.alive || enemy.team === hero.team || enemy.stealthTimer > 0) continue;
      const targetPt: Vec3 = {
        x: enemy.position.x,
        y: enemy.position.y + 1.35,
        z: enemy.position.z,
      };
      const delta = subVec3(targetPt, eyeOrigin);
      const dist = Math.hypot(delta.x, delta.y, delta.z);
      if (dist > 62 || dist < 0.5) continue;
      const align = dotVec3(
        { x: delta.x / dist, y: delta.y / dist, z: delta.z / dist },
        aimRay.direction
      );
      if (align < minCos) continue;
      if (!world.hasLineOfSight(eyeOrigin, targetPt)) continue;

      hero.deadeyeLockedIds.add(enemy.id);
      if (!prevLocked.has(enemy.id)) newlyLocked = true;
      enemy.lockedByHawkeyeTimer = 0.28;
    }

    if (newlyLocked && isLocal) {
      audio.playDeadeyeLockTick();
    }

    // 3 秒一滿且鷹眼仍存活：自動對所有鎖定敵人連射金色必殺左輪光束！
    if (hero.deadeyeTimer <= 0) {
      hero.deadeyeTimer = 0;
      const muzzle = hero.getWeaponMuzzleWorldPos();
      if (hero.deadeyeLockedIds.size > 0) {
        hero.triggerRecoil();
        ctx.playSound(() => audio.playDeadeyeFire(hero.deadeyeLockedIds.size), 85);
        for (const lockedId of hero.deadeyeLockedIds) {
          const enemy = allHeroes.find((h) => h.id === lockedId && h.alive);
          if (!enemy) continue;
          const hitPt: Vec3 = {
            x: enemy.position.x,
            y: enemy.position.y + 1.4,
            z: enemy.position.z,
          };
          vfx.spawnBeam(muzzle, hitPt, 0xfde047, 0.095, 0.28);
          ctx.applyDamage(enemy, Math.round(338 * dmgMult), hitPt, true, 0xfacc15, ' 死眼貫穿');
        }
      }
      hero.deadeyeLockedIds.clear();
    }
    return;
  }

  // R：手動換彈（6 發左輪）
  if (cmd.reload && hero.reloadTimer <= 0 && hero.ammo < hero.maxAmmo) {
    hero.reloadTimer = hero.config.reloadDuration ?? 1.25;
    hero.fanHammerActive = false;
  }

  // Q：戰術翻滾（不變：位移＋立刻裝滿 6 發左輪）
  if (cmd.skillQ && !hero.prevQ && hero.cdQ <= 0) {
    hero.startRoll(cmd);
    hero.cdQ = hero.config.skills.skillQ.cooldown;
    hero.fanHammerActive = false;
  }

  // 右鍵：快槍六連發（Fan the Hammer）— 一口氣高速連射清空剩餘左輪彈匣！
  if (
    cmd.secondary &&
    !hero.prevSecondary &&
    !hero.fanHammerActive &&
    hero.ammo > 0 &&
    hero.reloadTimer <= 0 &&
    hero.rollTimer <= 0
  ) {
    hero.fanHammerActive = true;
    hero.cdPrimary = 0;
  }

  if (hero.fanHammerActive) {
    if (hero.ammo <= 0 || hero.reloadTimer > 0 || hero.rollTimer > 0) {
      hero.fanHammerActive = false;
    } else if (hero.cdPrimary <= 0) {
      hero.triggerRecoil();
      ctx.playSound(() => audio.playLaserShot(true), 46);
      const rightX = Math.cos(hero.facingYaw);
      const rightZ = -Math.sin(hero.facingYaw);
      const spreadX = (Math.random() - 0.5) * 0.055;
      const spreadY = (Math.random() - 0.5) * 0.045;
      const dir = normalizeVec3({
        x: aimRay.direction.x + rightX * spreadX,
        y: aimRay.direction.y + spreadY,
        z: aimRay.direction.z + rightZ * spreadX,
      });
      ctx.fireHitscan(
        { origin: aimRay.origin, direction: dir },
        {
          damage: Math.round(36 * dmgMult),
          piercing: false,
          falloffStart: 14,
          maxRange: 28,
          beamColor: 0xfde047,
          beamRadius: 0.048,
          beamDuration: 0.1,
          isCrit: false,
        }
      );
      hero.cdPrimary = 0.095;
      hero.ammo = Math.max(0, hero.ammo - 1);
      if (hero.ammo === 0) {
        hero.fanHammerActive = false;
        hero.reloadTimer = hero.config.reloadDuration ?? 1.25;
      }
    }
    return;
  }

  // 左鍵：6 發左輪精準單發點射
  if (
    cmd.primary &&
    hero.reloadTimer <= 0 &&
    hero.rollTimer <= 0 &&
    hero.cdPrimary <= 0 &&
    hero.ammo > 0
  ) {
    hero.triggerRecoil();
    ctx.playSound(() => audio.playLaserShot(false), 48);
    ctx.fireHitscan(aimRay, {
      damage: Math.round(52 * dmgMult),
      piercing: false,
      falloffStart: 26,
      maxRange: 46,
      beamColor: hero.team === 'blue' ? 0x38bdf8 : 0xfb7185,
      beamRadius: 0.055,
      beamDuration: 0.13,
      isCrit: false,
    });
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.ammo = Math.max(0, hero.ammo - 1);
    if (hero.ammo === 0) {
      hero.reloadTimer = hero.config.reloadDuration ?? 1.25;
    }
  }
}

import { normalizeVec3, subVec3 } from '../../types/Team';
import { HeroSkillContext } from '../CombatContext';

/**
 * 3. 星語 (Starwhisper) — 追蹤奧術法球＋按住預覽延遲星爆／寒霜力場／星隕風暴
 */
export function updateStarwhisper(ctx: HeroSkillContext): void {
  const { hero, cmd, aimRay, isLocal, vfx, audio } = ctx;
  const dmgMult = hero.getDamageMultiplier();
  let previewVisible = false;
  let previewRadius = 3.5;
  let previewColor = 0xc084fc;
  let previewCastRange = 22;

  if (cmd.secondary && hero.cdSecondary <= 0) {
    hero.mageAimingSecondary = true;
    previewVisible = true;
    previewRadius = 3.6;
    previewColor = 0xd946ef;
    previewCastRange = 22;
  } else if (hero.mageAimingSecondary) {
    const targetPt = ctx.computeGroundTargetPoint(22);
    hero.mageAimingSecondary = false;
    hero.cdSecondary = hero.config.skills.secondary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playMagicCast(), 40);
    vfx.spawnDelayedRing(targetPt, 3.6, 0xe879f9, 0.5);
    ctx.addZone({
      kind: 'starburst',
      ownerId: hero.id,
      team: hero.team,
      center: { ...targetPt },
      radius: 3.6,
      damage: Math.round(150 * dmgMult),
      timer: 0.5,
    });
  }

  if (cmd.skillQ && hero.cdQ <= 0) {
    hero.mageAimingQ = true;
    previewVisible = true;
    previewRadius = 5.0;
    previewColor = 0x38bdf8;
    previewCastRange = 24;
  } else if (hero.mageAimingQ) {
    const targetPt = ctx.computeGroundTargetPoint(24);
    hero.mageAimingQ = false;
    hero.cdQ = hero.config.skills.skillQ.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playMagicCast(), 40);
    // 短暫延遲 0.55 秒警示充能圈後才正式觸發寒霜力場！
    vfx.spawnDelayedRing(targetPt, 5.0, 0x38bdf8, 0.55);
    ctx.addZone({
      kind: 'delayed_frost',
      ownerId: hero.id,
      team: hero.team,
      center: { ...targetPt },
      radius: 5.0,
      timer: 0.55,
    });
  }

  if (cmd.skillE && hero.cdE <= 0) {
    hero.mageAimingE = true;
    previewVisible = true;
    previewRadius = 7.5;
    previewColor = 0xf472b6;
    previewCastRange = 26;
  } else if (hero.mageAimingE) {
    const targetPt = ctx.computeGroundTargetPoint(26);
    hero.mageAimingE = false;
    hero.cdE = hero.config.skills.skillE.cooldown;
    hero.triggerRecoil();
    hero.triggerUltimateFx('☄ 星隕風暴 STARFALL STORM', 3.75);
    ctx.playSound(() => audio.playUltimateActivate(), 74);
    // 短暫延遲 0.75 秒巨大警示圈後才正式降下星隕光柱！
    vfx.spawnDelayedRing(targetPt, 7.5, 0xe879f9, 0.75);
    ctx.addZone({
      kind: 'delayed_starfall',
      ownerId: hero.id,
      team: hero.team,
      center: { ...targetPt },
      radius: 7.5,
      timer: 0.75,
    });
  }

  if (isLocal) {
    if (previewVisible) {
      const previewPt = ctx.computeGroundTargetPoint(previewCastRange);
      vfx.setGroundPreview(true, previewPt, previewRadius, previewColor, true);
    } else {
      vfx.setGroundPreview(false);
    }
  }

  if (cmd.primary && hero.cdPrimary <= 0) {
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playMagicCast(), 40);
    const muzzle = hero.getWeaponMuzzleWorldPos();
    const homingTarget = ctx.findHomingTarget(28, 34, false);

    let launchDir = aimRay.direction;
    if (homingTarget) {
      launchDir = normalizeVec3(
        subVec3(
          {
            x: homingTarget.position.x,
            y: homingTarget.position.y + Math.min(2.2, homingTarget.height * 0.55),
            z: homingTarget.position.z,
          },
          muzzle
        )
      );
    }

    ctx.spawnProjectile({
      ownerId: hero.id,
      team: hero.team,
      kind: 'arcane_orb',
      origin: muzzle,
      direction: launchDir,
      speed: 24,
      damage: Math.round(66 * dmgMult),
      falloffStart: 18,
      maxRange: 30,
      radius: 0.3,
      maxLifetime: 1.6,
      color: hero.team === 'blue' ? 0xd8b4fe : 0xf472b6,
      homingTargetId: homingTarget?.id ?? null,
      homingTurnRate: 8.5,
    });
  }
}

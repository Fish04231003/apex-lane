import { CombatTarget } from '../../types/HeroTypes';
import { Vec3 } from '../../types/Team';
import { HeroSkillContext } from '../CombatContext';

/**
 * 8. 雷鳴 (Volt) — 即時閃電射線＋連鎖閃電＋3 次充能瞬步＋無敵暗黑雷球引爆
 */
export function updateVolt(ctx: HeroSkillContext): void {
  const { dt, hero, cmd, aimRay, targets, world, vfx, audio } = ctx;
  const dmgMult = hero.getDamageMultiplier();

  const detonateVoltOrb = (): void => {
    hero.voltOrbTimer = 0;
    hero.invulnerableTimer = 0;
    hero.cdE = hero.config.skills.skillE.cooldown;
    vfx.spawnShockwave(hero.position, 7.5, 0xfacc15, 0.65, 4.8);
    vfx.spawnImpactBurst({ x: hero.position.x, y: hero.position.y + 1.3, z: hero.position.z }, 0xfef08a, 1.3);
    ctx.playSound(() => audio.playLightningZap(), 46);

    for (const t of targets) {
      if (!t.alive || t.id === hero.id) continue;
      if (t.targetKind !== 'wall' && t.team === hero.team) continue;
      const d = Math.hypot(t.position.x - hero.position.x, t.position.z - hero.position.z);
      if (d <= 7.5 + t.radius && Math.abs(t.position.y - hero.position.y) <= 3.6) {
        vfx.spawnChainBolt(
          { x: hero.position.x, y: hero.position.y + 1.4, z: hero.position.z },
          { x: t.position.x, y: t.position.y + 1.4, z: t.position.z },
          0xfef08a
        );
        const dealt = ctx.applyDamage(
          t,
          Math.round(145 * dmgMult),
          { x: t.position.x, y: t.position.y + 1.5, z: t.position.z },
          true,
          0xfacc15,
          ' 雷爆暈眩 1.2s'
        );
        if (dealt > 0) {
          t.applyStun(1.2);
        }
      }
    }
  };

  // 若正處於「暗黑雷球」無敵高速移動型態：再按一次 E 或倒數結束立即引爆閃電暈眩！
  if (hero.voltOrbTimer > 0) {
    hero.voltOrbTimer -= dt;
    hero.invulnerableTimer = Math.max(hero.invulnerableTimer, 0.12);
    if ((cmd.skillE && !hero.prevE) || hero.voltOrbTimer <= 0) {
      detonateVoltOrb();
    }
    return;
  }

  // E：化身暗黑閃電雷球（3.5 秒高速無敵移動，再按 E 或結束時 7.5m 爆裂暈眩！）
  if (cmd.skillE && !hero.prevE && hero.cdE <= 0) {
    hero.voltOrbTimer = 3.5;
    hero.invulnerableTimer = 3.5;
    hero.triggerUltimateFx('⚡ 暗黑雷球 DARK ORB (無敵・再按 E 引爆)', 3.5);
    vfx.spawnShockwave(hero.position, 4.5, 0xfacc15, 0.45, 3.0);
    ctx.playSound(() => audio.playUltimateActivate(), 74);
    return;
  }

  // 左鍵：即時命中閃電線（打中立刻扣血！）
  if (cmd.primary && hero.cdPrimary <= 0) {
    hero.cdPrimary = hero.config.skills.primary.cooldown;
    hero.triggerRecoil();
    ctx.playSound(() => audio.playLightningZap(), 46);
    ctx.fireHitscan(aimRay, {
      damage: Math.round(44 * dmgMult),
      piercing: false,
      falloffStart: 18,
      maxRange: 30,
      beamColor: 0xfef08a,
      beamRadius: 0.055,
      beamDuration: 0.14,
      isCrit: false,
      useChainBolt: true,
    });
  }

  // 右鍵：連鎖閃電（不變：命中前方敵人並彈跳最多 2 名周圍目標！）
  if (cmd.secondary && !hero.prevSecondary && hero.cdSecondary <= 0) {
    const primaryTarget = ctx.findHomingTarget(23, 28, false);
    if (primaryTarget) {
      hero.cdSecondary = hero.config.skills.secondary.cooldown;
      hero.triggerRecoil();
      ctx.playSound(() => audio.playLightningZap(), 46);

      const hitIds = new Set<string>();
      let prevPos = hero.getWeaponMuzzleWorldPos();
      let current: CombatTarget | null = primaryTarget;
      const damages = [95, 72, 58];

      for (let hop = 0; hop < 3 && current; hop++) {
        hitIds.add(current.id);
        const curPt: Vec3 = {
          x: current.position.x,
          y: current.position.y + Math.min(1.6, current.height * 0.6),
          z: current.position.z,
        };
        vfx.spawnChainBolt(prevPos, curPt, 0xfef08a);
        ctx.applyDamage(
          current,
          Math.round(damages[hop] * dmgMult),
          curPt,
          hop === 0,
          0xfacc15,
          hop > 0 ? ' 連鎖' : ''
        );
        prevPos = curPt;

        let nextBest: CombatTarget | null = null;
        let bestD = 10.5;
        for (const cand of targets) {
          if (!cand.alive || hitIds.has(cand.id)) continue;
          if (cand.targetKind !== 'wall' && cand.team === hero.team) continue;
          const d = Math.hypot(cand.position.x - current.position.x, cand.position.z - current.position.z);
          if (d < bestD) {
            bestD = d;
            nextBest = cand;
          }
        }
        current = nextBest;
      }
    }
  }

  // Q：三連充能雷光瞬步（每 5 秒充能 1 次，最多疊 3 層！）
  if (cmd.skillQ && !hero.prevQ && hero.qCharges > 0 && hero.cdQ <= 0) {
    if (hero.qCharges >= hero.qMaxCharges) {
      hero.qRechargeTimer = 5.0;
    }
    hero.qCharges = Math.max(0, hero.qCharges - 1);
    hero.cdQ = 0.25;
    const startPos = { ...hero.position };
    const fx = -Math.sin(cmd.aimYaw);
    const fz = -Math.cos(cmd.aimYaw);
    const blinkDist = 11.0;
    const wallHit = world.raycast(
      { x: hero.position.x, y: hero.position.y + 1.0, z: hero.position.z },
      { x: fx, y: 0, z: fz },
      blinkDist,
      { filter: 'movement' }
    );
    const safeDist = wallHit ? Math.max(0.5, wallHit.distance - hero.radius - 0.3) : blinkDist;
    hero.position.x += fx * safeDist;
    hero.position.z += fz * safeDist;
    vfx.spawnChainBolt(
      { x: startPos.x, y: startPos.y + 1.2, z: startPos.z },
      { x: hero.position.x, y: hero.position.y + 1.2, z: hero.position.z },
      0xfef08a
    );
    vfx.spawnShockwave(hero.position, 4.2, 0xeab308, 0.35);
    ctx.playSound(() => audio.playLightningZap(), 46);

    for (const t of targets) {
      if (!t.alive || t.id === hero.id) continue;
      if (t.targetKind !== 'wall' && t.team === hero.team) continue;
      const d = Math.hypot(t.position.x - hero.position.x, t.position.z - hero.position.z);
      if (d <= 4.2 + t.radius) {
        ctx.applyDamage(
          t,
          Math.round(60 * dmgMult),
          { x: t.position.x, y: t.position.y + 1.5, z: t.position.z },
          false,
          0xfacc15,
          ' 感電'
        );
      }
    }
  }
}

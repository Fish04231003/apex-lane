import * as THREE from 'three';
import { Hero } from '../entities/Hero';
import { HERO_CONFIGS, HERO_ORDER, HeroId } from '../game/types/HeroTypes';

const portraitCache = new Map<HeroId, string>();
let generated = false;

/**
 * 離屏 3D 實機英雄肖像拍攝器
 * - 使用真實 3D 英雄模型在攝影棚光影下拍攝每位英雄的高清透明背景展示圖並快取
 * - 未來只要在 HERO_ORDER 新增任何英雄，皆會自動產生對應人物展示圖，零額外維護成本！
 */
export function ensureHeroPortraits(): void {
  if (generated) return;
  generated = true;

  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(220, 220, false);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 25);
    camera.position.set(0.48, 1.54, -2.76);
    camera.lookAt(0, 1.32, 0);

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 1.65);
    const key = new THREE.DirectionalLight(0xfff7ed, 1.85);
    key.position.set(2.4, 4.2, -3.4);
    const fill = new THREE.DirectionalLight(0xbae6fd, 0.65);
    fill.position.set(-2.6, 2.0, -2.0);
    const rim = new THREE.PointLight(0x38bdf8, 4.8, 12);
    rim.position.set(-1.8, 2.5, 1.8);
    scene.add(hemi, key, fill, rim);

    for (const heroId of HERO_ORDER) {
      const cfg = HERO_CONFIGS[heroId];
      rim.color.setHex(cfg.accentHex);

      const hero = new Hero(`portrait-${heroId}`, 'blue', heroId, { x: 0, y: 0, z: 0 }, false);
      hero.facingYaw = 0.24;
      hero.syncVisual(0.016);
      scene.add(hero.mesh);

      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL('image/png');
      portraitCache.set(heroId, dataUrl);

      scene.remove(hero.mesh);
      hero.mesh.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m) => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      });
    }
  } catch {
    // 若瀏覽器暫時無法建立離屏 WebGL，退回優雅的向量徽章底圖，絕不影響大廳運作
  } finally {
    if (renderer) {
      renderer.forceContextLoss();
      renderer.dispose();
    }
  }
}

export function getHeroPortrait(heroId: HeroId): string {
  if (!generated) {
    ensureHeroPortraits();
  }
  return portraitCache.get(heroId) ?? '';
}

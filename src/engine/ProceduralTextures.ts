import * as THREE from 'three';
import { GameMode } from '../game/types/MatchConfig';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface ModeAtmosphereSpec {
  zenith: string;
  midSky: string;
  horizon: string;
  groundBounce: string;
  sunColor: string;
  sunHex: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimHex: number;
  rimIntensity: number;
  fogHex: number;
  fogDensity: number;
  starsOpacity: number;
}

export const MODE_ATMOSPHERES: Record<GameMode, ModeAtmosphereSpec> = {
  push_3lane: {
    zenith: '#0c1d3d',
    midSky: '#1d4473',
    horizon: '#67b6d6',
    groundBounce: '#182b29',
    sunColor: '#fff1d0',
    sunHex: 0xfff3d6,
    sunIntensity: 1.85,
    sunPos: [62, 96, 48],
    hemiSkyHex: 0xcbe8ff,
    hemiGroundHex: 0x26433e,
    hemiIntensity: 1.35,
    rimHex: 0x38bdf8,
    rimIntensity: 0.58,
    fogHex: 0x234263,
    fogDensity: 0.0014,
    starsOpacity: 0.35,
  },
  team_deathmatch: {
    zenith: '#162849',
    midSky: '#2e5582',
    horizon: '#e8a87c',
    groundBounce: '#263244',
    sunColor: '#ffdfa8',
    sunHex: 0xffe6bd,
    sunIntensity: 2.0,
    sunPos: [58, 72, -38],
    hemiSkyHex: 0xffe9d2,
    hemiGroundHex: 0x2d3e56,
    hemiIntensity: 1.45,
    rimHex: 0x60a5fa,
    rimIntensity: 0.65,
    fogHex: 0x354b66,
    fogDensity: 0.0016,
    starsOpacity: 0.15,
  },
  elimination: {
    zenith: '#0e1f3a',
    midSky: '#22456b',
    horizon: '#7fb3d5',
    groundBounce: '#1f2b3d',
    sunColor: '#e0f2fe',
    sunHex: 0xf1f5f9,
    sunIntensity: 1.9,
    sunPos: [-54, 84, 42],
    hemiSkyHex: 0xdbeafe,
    hemiGroundHex: 0x29384e,
    hemiIntensity: 1.4,
    rimHex: 0x38bdf8,
    rimIntensity: 0.7,
    fogHex: 0x27405c,
    fogDensity: 0.0015,
    starsOpacity: 0.25,
  },
  payload_escort: {
    zenith: '#1c1d3e',
    midSky: '#4a3d66',
    horizon: '#f59e6c',
    groundBounce: '#2a2a38',
    sunColor: '#ffd28e',
    sunHex: 0xffd79e,
    sunIntensity: 2.1,
    sunPos: [70, 62, -55],
    hemiSkyHex: 0xfde2c4,
    hemiGroundHex: 0x323b52,
    hemiIntensity: 1.42,
    rimHex: 0x38bdf8,
    rimIntensity: 0.68,
    fogHex: 0x453e59,
    fogDensity: 0.0014,
    starsOpacity: 0.2,
  },
};

function configureTiledTexture(canvas: HTMLCanvasElement, isColor = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  return tex;
}

function addSurfaceNoise(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  strength: number
): void {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 2400; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const size = 1 + rand() * 3.5;
    const bright = rand() > 0.5 ? 255 : 0;
    const alpha = rand() * strength;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha.toFixed(3)})`;
    ctx.fillRect(x, y, size, size);
  }
}

/**
 * 建築級戰術混凝土／金屬板牆面貼圖（告別純色塑膠方塊感！）
 */
export function createArchitecturalWallTextures(
  theme: 'tdm' | 'jungle' | 'boundary'
): PbrTextureSet {
  const size = 512;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const bCtx = cBump.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  if (theme === 'jungle') {
    // 峽谷古老石磚＋青苔岩壁
    ctx.fillStyle = '#24403a';
    ctx.fillRect(0, 0, size, size);
    const rows = 4;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * 128;
      for (let c = -1; c <= 2; c++) {
        const x = c * 256 + offset;
        const shade = ((r * 7 + c * 13) & 3) * 6;
        ctx.fillStyle = `rgb(${34 + shade}, ${64 + shade}, ${58 + shade})`;
        ctx.fillRect(x + 4, y + 4, 248, rowH - 8);

        ctx.strokeStyle = 'rgba(15, 23, 28, 0.72)';
        ctx.lineWidth = 6;
        ctx.strokeRect(x + 3, y + 3, 250, rowH - 6);

        ctx.strokeStyle = 'rgba(94, 234, 212, 0.14)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 8, y + 8);
        ctx.lineTo(x + 244, y + 8);
        ctx.stroke();

        bCtx.fillStyle = '#a0a0a0';
        bCtx.fillRect(x + 6, y + 6, 244, rowH - 12);
        bCtx.strokeStyle = '#303030';
        bCtx.lineWidth = 7;
        bCtx.strokeRect(x + 3, y + 3, 250, rowH - 6);
      }
    }
    // 細緻青苔脈絡
    ctx.fillStyle = 'rgba(45, 138, 96, 0.22)';
    for (let i = 0; i < 18; i++) {
      const mx = ((i * 97) % size);
      const my = ((i * 61) % size);
      ctx.beginPath();
      ctx.arc(mx, my, 18 + (i % 5) * 9, 0, Math.PI * 2);
      ctx.fill();
    }
    addSurfaceNoise(ctx, size, size, 107, 0.06);
    addSurfaceNoise(bCtx, size, size, 107, 0.12);
  } else if (theme === 'boundary') {
    // 競技場外圍強化裝甲鋼板牆
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 128) {
      ctx.fillStyle = y % 256 === 0 ? '#243247' : '#1b2638';
      ctx.fillRect(0, y, size, 124);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, y + 124, size, 4);
      bCtx.fillStyle = '#989898';
      bCtx.fillRect(0, y + 3, size, 118);
      bCtx.fillStyle = '#383838';
      bCtx.fillRect(0, y + 122, size, 6);
    }
    for (let x = 0; x < size; x += 256) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
      ctx.fillRect(x, 0, 5, size);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.fillRect(x + 6, 0, 2, size);
    }
    // 低調科技導引條
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.fillRect(0, 248, size, 6);
    addSurfaceNoise(ctx, size, size, 211, 0.045);
    addSurfaceNoise(bCtx, size, size, 211, 0.08);
  } else {
    // Valorant / Overwatch 風格精裝戰術水泥＋鋁合金切縫板
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, size, size);
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const px = c * 256;
        const py = r * 256;
        const grad = ctx.createLinearGradient(px, py, px, py + 256);
        grad.addColorStop(0, '#5a6b82');
        grad.addColorStop(1, '#3f4f66');
        ctx.fillStyle = grad;
        ctx.fillRect(px + 4, py + 4, 248, 248);

        // 面板凹槽切線與亮邊倒角
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
        ctx.lineWidth = 4;
        ctx.strokeRect(px + 2, py + 2, 252, 252);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.2)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px + 6, py + 6);
        ctx.lineTo(px + 250, py + 6);
        ctx.stroke();

        // 四角工業螺絲孔
        const bolts = [
          [px + 20, py + 20],
          [px + 236, py + 20],
          [px + 20, py + 236],
          [px + 236, py + 236],
        ];
        for (const [bx, by] of bolts) {
          ctx.fillStyle = '#1e293b';
          ctx.beginPath();
          ctx.arc(bx, by, 4, 0, Math.PI * 2);
          ctx.fill();
          bCtx.fillStyle = '#303030';
          bCtx.beginPath();
          bCtx.arc(bx, by, 5, 0, Math.PI * 2);
          bCtx.fill();
        }

        bCtx.fillStyle = '#9e9e9e';
        bCtx.fillRect(px + 6, py + 6, 244, 244);
        bCtx.strokeStyle = '#363636';
        bCtx.lineWidth = 6;
        bCtx.strokeRect(px + 2, py + 2, 252, 252);
      }
    }
    // 戰術橫條修飾線
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.fillRect(0, 396, size, 12);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.14)';
    ctx.fillRect(0, 410, size, 4);

    addSurfaceNoise(ctx, size, size, 307, 0.05);
    addSurfaceNoise(bCtx, size, size, 307, 0.1);
  }

  return {
    map: configureTiledTexture(cMap, true),
    bumpMap: configureTiledTexture(cBump, false),
  };
}

/**
 * CS / 特戰風格「戰術加強貨櫃箱」紋理（瓦楞壓紋＋鋼角框架＋斜紋警示帶＋噴漆編號）
 */
export function createCargoCrateTextures(): PbrTextureSet {
  const size = 512;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const bCtx = cBump.getContext('2d')!;

  // 暖工業橘棕鋼箱底色
  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, '#c07a3e');
  bg.addColorStop(1, '#8c5325');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // 垂直瓦楞波紋凹槽
  for (let x = 44; x < size - 44; x += 36) {
    ctx.fillStyle = 'rgba(255, 237, 213, 0.14)';
    ctx.fillRect(x, 42, 12, size - 84);
    ctx.fillStyle = 'rgba(30, 18, 10, 0.34)';
    ctx.fillRect(x + 14, 42, 10, size - 84);

    bCtx.fillStyle = '#c4c4c4';
    bCtx.fillRect(x, 42, 12, size - 84);
    bCtx.fillStyle = '#404040';
    bCtx.fillRect(x + 14, 42, 10, size - 84);
  }

  // 外框重型鋼骨結構
  ctx.strokeStyle = '#3a2a20';
  ctx.lineWidth = 38;
  ctx.strokeRect(19, 19, size - 38, size - 38);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.38)';
  ctx.lineWidth = 4;
  ctx.strokeRect(38, 38, size - 76, size - 76);

  bCtx.strokeStyle = '#d8d8d8';
  bCtx.lineWidth = 36;
  bCtx.strokeRect(18, 18, size - 36, size - 36);

  // 中央水平強化樑
  ctx.fillStyle = '#2d2522';
  ctx.fillRect(36, size / 2 - 14, size - 72, 28);
  bCtx.fillStyle = '#e0e0e0';
  bCtx.fillRect(36, size / 2 - 14, size - 72, 28);

  // 底部黃黑斜紋安全標誌條
  ctx.save();
  ctx.beginPath();
  ctx.rect(42, size - 78, size - 84, 24);
  ctx.clip();
  ctx.fillStyle = '#eab308';
  ctx.fillRect(42, size - 78, size - 84, 24);
  ctx.fillStyle = '#18181b';
  for (let x = -40; x < size + 40; x += 34) {
    ctx.beginPath();
    ctx.moveTo(x, size - 78);
    ctx.lineTo(x + 16, size - 78);
    ctx.lineTo(x - 2, size - 54);
    ctx.lineTo(x - 18, size - 54);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 科技軍規噴漆字樣
  ctx.fillStyle = 'rgba(255, 247, 237, 0.55)';
  ctx.font = '900 28px "Segoe UI", sans-serif';
  ctx.fillText('APEX-04', 56, 92);

  addSurfaceNoise(ctx, size, size, 419, 0.055);
  addSurfaceNoise(bCtx, size, size, 419, 0.09);

  return {
    map: configureTiledTexture(cMap, true),
    bumpMap: configureTiledTexture(cBump, false),
  };
}

/**
 * 高台與斜坡防滑金屬菱格平台紋理
 */
export function createDeckingTextures(): PbrTextureSet {
  const size = 256;
  const cMap = document.createElement('canvas');
  cMap.width = size;
  cMap.height = size;
  const ctx = cMap.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const bCtx = cBump.getContext('2d')!;

  ctx.fillStyle = '#384b63';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // 磚格接縫
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  ctx.strokeRect(1.5, 1.5, size / 2 - 1.5, size / 2 - 1.5);
  ctx.strokeRect(size / 2, size / 2, size / 2 - 1.5, size / 2 - 1.5);

  // 防滑微斜紋壓花
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.14)';
  bCtx.strokeStyle = '#bcbcbc';
  ctx.lineWidth = 2;
  bCtx.lineWidth = 2;
  for (let y = 16; y < size; y += 32) {
    for (let x = 16; x < size; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x - 6, y - 4);
      ctx.lineTo(x + 6, y + 4);
      ctx.stroke();
      bCtx.beginPath();
      bCtx.moveTo(x - 6, y - 4);
      bCtx.lineTo(x + 6, y + 4);
      bCtx.stroke();
    }
  }

  addSurfaceNoise(ctx, size, size, 523, 0.04);

  return {
    map: configureTiledTexture(cMap, true),
    bumpMap: configureTiledTexture(cBump, false),
  };
}

/**
 * 通用微顆粒地面凹凸貼圖（讓戰術地磚與峽谷石道在光線下產生立體質感！）
 */
export function createFloorBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#484848';
  ctx.lineWidth = 3;
  for (let i = 0; i <= size; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  addSurfaceNoise(ctx, size, size, 773, 0.14);
  const tex = configureTiledTexture(c, false);
  tex.repeat.set(16, 16);
  return tex;
}

/**
 * 依公尺尺度重設 BoxGeometry 六面 UV，確保任何長寬高的牆體／箱體貼圖都不拉扯變形！
 */
export function createWorldTiledBoxGeometry(
  sx: number,
  sy: number,
  sz: number,
  tileMeters = 4.0
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry 六面順序：+X (sz×sy), -X (sz×sy), +Y (sx×sz), -Y (sx×sz), +Z (sx×sy), -Z (sx×sy)
  const faceScales: Array<[number, number]> = [
    [sz / tileMeters, sy / tileMeters],
    [sz / tileMeters, sy / tileMeters],
    [sx / tileMeters, sz / tileMeters],
    [sx / tileMeters, sz / tileMeters],
    [sx / tileMeters, sy / tileMeters],
    [sx / tileMeters, sy / tileMeters],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = faceScales[f];
    const base = f * 4;
    for (let v = 0; v < 4; v++) {
      uv.setXY(base + v, uv.getX(base + v) * su, uv.getY(base + v) * sv);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * 程式化 360° 等距圓柱天空盒貼圖（支援太陽暈光、漸層暮色、風格化雲帶與點點繁星，兼作 PBR 環境反射貼圖！）
 */
export function createSkyEquirectangularTexture(spec: ModeAtmosphereSpec): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // 1. 天空垂直大氣漸層
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0.0, spec.zenith);
  skyGrad.addColorStop(0.28, spec.midSky);
  skyGrad.addColorStop(0.49, spec.horizon);
  skyGrad.addColorStop(0.54, spec.groundBounce);
  skyGrad.addColorStop(1.0, '#09111f');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // 2. 天頂細緻繁星
  if (spec.starsOpacity > 0) {
    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 160; i++) {
      const sx = rand() * w;
      const sy = rand() * (h * 0.34);
      const r = 0.6 + rand() * 1.4;
      const a = (0.35 + rand() * 0.65) * spec.starsOpacity;
      ctx.fillStyle = `rgba(241, 245, 249, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. 風格化日出／暮光太陽與柔和光暈（方位對齊主平行光）
  const [lx, ly, lz] = spec.sunPos;
  const yaw = Math.atan2(lx, lz);
  const elev = Math.atan2(ly, Math.hypot(lx, lz));
  const sunU = (((yaw / (Math.PI * 2)) % 1) + 1) % 1;
  const sunV = 0.5 - elev / Math.PI;
  const sunX = sunU * w;
  const sunY = sunV * h;

  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 175);
  halo.addColorStop(0, '#ffffff');
  halo.addColorStop(0.14, spec.sunColor);
  halo.addColorStop(0.42, 'rgba(255, 224, 178, 0.25)');
  halo.addColorStop(1, 'rgba(255, 224, 178, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h * 0.55);

  // 4. 風格化水平雲帶（增加天空景深與空間尺度感）
  ctx.fillStyle = 'rgba(255, 255, 255, 0.085)';
  for (let i = 0; i < 14; i++) {
    const cx = ((i * 89 + 40) % w);
    const cy = h * (0.31 + (i % 4) * 0.038);
    const cw = 90 + (i % 5) * 42;
    const ch = 10 + (i % 3) * 6;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. 地平線柔和霧光帶
  const hGlow = ctx.createLinearGradient(0, h * 0.43, 0, h * 0.56);
  hGlow.addColorStop(0, 'rgba(255, 255, 255, 0)');
  hGlow.addColorStop(0.5, 'rgba(255, 240, 220, 0.16)');
  hGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = hGlow;
  ctx.fillRect(0, h * 0.43, w, h * 0.14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

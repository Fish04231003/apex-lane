import * as THREE from 'three';
import { GameMode } from '../game/types/MatchConfig';
import {
  createSkyEquirectangularTexture,
  MODE_ATMOSPHERES,
} from './ProceduralTextures';

/**
 * 場景與大氣光影管理（360° 程式化天空盒、PMREM 金屬環境反射、四模式專屬日照與距離霧）
 */
export class SceneManager {
  public readonly scene: THREE.Scene;

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly pmremCache = new Map<
    GameMode,
    { skyTex: THREE.CanvasTexture; envRT: THREE.WebGLRenderTarget }
  >();
  private pmremGen: THREE.PMREMGenerator | null = null;
  private currentMode: GameMode | null = null;

  constructor(webglRenderer?: THREE.WebGLRenderer) {
    this.scene = new THREE.Scene();

    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x24344d, 1.35);
    this.hemiLight.position.set(0, 100, 0);
    this.scene.add(this.hemiLight);

    // 主方向光（涵蓋 220×220 峽谷與所有戰術地圖陰影）
    this.dirLight = new THREE.DirectionalLight(0xfff3d6, 1.85);
    this.dirLight.position.set(62, 96, 48);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 10;
    this.dirLight.shadow.camera.far = 340;
    this.dirLight.shadow.camera.left = -125;
    this.dirLight.shadow.camera.right = 125;
    this.dirLight.shadow.camera.top = 125;
    this.dirLight.shadow.camera.bottom = -125;
    this.dirLight.shadow.bias = -0.0004;
    this.dirLight.shadow.normalBias = 0.04;
    this.scene.add(this.dirLight);

    // 背側冷色輪廓補光，讓掩體與敵人剪影更立體分明
    this.rimLight = new THREE.DirectionalLight(0x60a5fa, 0.58);
    this.rimLight.position.set(-45, 36, -42);
    this.scene.add(this.rimLight);

    if (webglRenderer) {
      this.pmremGen = new THREE.PMREMGenerator(webglRenderer);
      this.pmremGen.compileEquirectangularShader();
    }

    this.applyModeAtmosphere('push_3lane');
  }

  public getEnvironmentTexture(): THREE.Texture | null {
    return this.scene.environment;
  }

  /**
   * 瀏覽器觸發 WebGL Context Restored 後自動重建天空盒、PMREM 環境光反射貼圖與主光陰影貼圖，徹底根治畫面變黑！
   */
  public handleContextRestored(webglRenderer: THREE.WebGLRenderer): void {
    const modeToRestore = this.currentMode ?? 'push_3lane';
    for (const entry of this.pmremCache.values()) {
      entry.skyTex.dispose();
      entry.envRT.dispose();
    }
    this.pmremCache.clear();
    if (this.pmremGen) {
      this.pmremGen.dispose();
    }
    this.pmremGen = new THREE.PMREMGenerator(webglRenderer);
    this.pmremGen.compileEquirectangularShader();

    if (this.dirLight.shadow.map) {
      this.dirLight.shadow.map.dispose();
      this.dirLight.shadow.map = null;
    }
    this.dirLight.shadow.needsUpdate = true;

    this.currentMode = null;
    this.applyModeAtmosphere(modeToRestore);
  }

  /**
   * 依對戰模式套用專屬天空盒、PBR 金屬環境反射、日照色溫與大氣距離霧
   */
  public applyModeAtmosphere(mode: GameMode): void {
    if (this.currentMode === mode) return;
    this.currentMode = mode;

    const spec = MODE_ATMOSPHERES[mode];
    let cached = this.pmremCache.get(mode);
    if (!cached) {
      const skyTex = createSkyEquirectangularTexture(spec);
      const envRT = this.pmremGen
        ? this.pmremGen.fromEquirectangular(skyTex)
        : null;
      if (envRT) {
        cached = { skyTex, envRT };
        this.pmremCache.set(mode, cached);
      } else {
        this.scene.background = skyTex;
      }
    }

    if (cached) {
      this.scene.background = cached.skyTex;
      this.scene.environment = cached.envRT.texture;
      this.scene.environmentIntensity = 0.72;
    }

    this.scene.fog = new THREE.FogExp2(spec.fogHex, spec.fogDensity);
    this.hemiLight.color.setHex(spec.hemiSkyHex);
    this.hemiLight.groundColor.setHex(spec.hemiGroundHex);
    this.hemiLight.intensity = spec.hemiIntensity;

    this.dirLight.color.setHex(spec.sunHex);
    this.dirLight.intensity = spec.sunIntensity;
    this.dirLight.position.set(spec.sunPos[0], spec.sunPos[1], spec.sunPos[2]);

    this.rimLight.color.setHex(spec.rimHex);
    this.rimLight.intensity = spec.rimIntensity;
  }
}

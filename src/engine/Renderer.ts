import * as THREE from 'three';

/**
 * WebGL 渲染器封裝（支援雙層渲染：世界場景 + 獨立深度清除的第一人稱武器層，絕不穿牆）
 */
export class Renderer {
  public readonly webgl: THREE.WebGLRenderer;

  constructor(canvas: HTMLCanvasElement) {
    this.webgl = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.webgl.setSize(window.innerWidth, window.innerHeight);
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.12;
    this.webgl.autoClear = false;
  }

  public resize(width: number, height: number): void {
    this.webgl.setSize(width, height);
  }

  public render(
    worldScene: THREE.Scene,
    worldCamera: THREE.Camera,
    viewmodelScene?: THREE.Scene,
    viewmodelCamera?: THREE.Camera
  ): void {
    this.webgl.clear();
    this.webgl.render(worldScene, worldCamera);
    if (viewmodelScene && viewmodelCamera) {
      this.webgl.clearDepth();
      this.webgl.render(viewmodelScene, viewmodelCamera);
    }
  }
}

import * as THREE from 'three';

/**
 * WebGL 渲染器封裝
 * - 支援雙層渲染：世界場景 + 獨立深度清除的第一人稱武器層（絕不穿牆）
 * - 內建 GPU WebGL Context Lost / Restored 自動防護與恢復機制，避免筆電顯卡重置後世界變全黑！
 */
export class Renderer {
  public readonly webgl: THREE.WebGLRenderer;
  private contextLost = false;
  private readonly restoreListeners = new Set<() => void>();

  constructor(canvas: HTMLCanvasElement) {
    this.webgl = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    // 上限 1.5x：兼顧銳利畫質並大幅降低筆電顯存壓力與 GPU 重置風險
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.webgl.setSize(window.innerWidth, window.innerHeight);
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.12;
    this.webgl.autoClear = false;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });

    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.webgl.shadowMap.needsUpdate = true;
      for (const cb of this.restoreListeners) {
        cb();
      }
    });
  }

  public onContextRestored(cb: () => void): () => void {
    this.restoreListeners.add(cb);
    return () => this.restoreListeners.delete(cb);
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
    if (this.contextLost || this.webgl.getContext().isContextLost()) return;
    this.webgl.clear();
    this.webgl.render(worldScene, worldCamera);
    if (viewmodelScene && viewmodelCamera) {
      this.webgl.clearDepth();
      this.webgl.render(viewmodelScene, viewmodelCamera);
    }
  }
}

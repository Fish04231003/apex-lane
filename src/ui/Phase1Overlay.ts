import { Vec3 } from '../game/types/Team';

export interface Phase1DebugInfo {
  position: Vec3;
  grounded: boolean;
  onHighGround: boolean;
  fps: number;
  locked: boolean;
  fallbackMode?: boolean;
}

/**
 * 階段 1 測試介面：點擊進入鎖定視角、ESC 暫停遮罩、鍵位提示與即時狀態監控
 */
export class Phase1Overlay {
  private readonly overlayEl: HTMLDivElement;
  private readonly debugEl: HTMLDivElement;
  private readonly centerDotEl: HTMLDivElement;

  constructor(root: HTMLElement, onRequestPlay: () => void) {
    // 1. 中央微弱視角參考點（鎖定滑鼠時顯示）
    this.centerDotEl = document.createElement('div');
    this.centerDotEl.className = 'p1-center-dot';
    root.appendChild(this.centerDotEl);

    // 2. 左上角即時物理狀態列
    this.debugEl = document.createElement('div');
    this.debugEl.className = 'p1-hud-top-left';
    root.appendChild(this.debugEl);

    // 3. 左下角操作說明
    const controlsEl = document.createElement('div');
    controlsEl.className = 'p1-hud-bottom-left';
    controlsEl.innerHTML = `
      <div><strong>階段 1 測試模式</strong>｜立體地圖與第三人稱移動</div>
      <div>WASD 移動｜Space 跳躍｜滑鼠 轉動越肩視角｜ESC 暫停解鎖</div>
    `;
    root.appendChild(controlsEl);

    // 4. 全螢幕開始／暫停遮罩
    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'p1-overlay';
    this.overlayEl.innerHTML = `
      <div class="p1-card">
        <div class="p1-badge">PHASE 1 PROTOTYPE</div>
        <h1>3D 立體 MOBA 競技場</h1>
        <p>點擊畫面任意處鎖定滑鼠並開始測試。<br/>請試著走上兩側斜坡登上二樓高台，並貼近掩體旋轉鏡頭測試防穿牆！</p>
        <div class="p1-start-btn">點擊畫面進入操作</div>
        <div class="p1-keys-grid">
          <div><kbd>W A S D</kbd>移動</div>
          <div><kbd>Space</kbd>跳躍</div>
          <div><kbd>Mouse</kbd>越肩視角</div>
          <div><kbd>ESC</kbd>暫停 / 解鎖</div>
        </div>
      </div>
    `;
    this.overlayEl.addEventListener('click', () => onRequestPlay());
    root.appendChild(this.overlayEl);
  }

  public setLocked(locked: boolean): void {
    this.overlayEl.classList.toggle('hidden', locked);
    this.centerDotEl.classList.toggle('visible', locked);
  }

  public updateDebug(info: Phase1DebugInfo): void {
    const zoneLabel = info.onHighGround
      ? '<span class="val-warn">二樓高台 (High Ground)</span>'
      : info.grounded
        ? '<span class="val-ok">地面 / 斜坡</span>'
        : '<span class="val-warn">跳躍滯空</span>';

    const lockLabel = info.locked
      ? info.fallbackMode
        ? '<span class="val-ok">拖曳視角模式</span>'
        : '<span class="val-ok">已鎖定 (Pointer Lock)</span>'
      : '<span class="val-warn">已暫停 (點擊畫面)</span>';

    this.debugEl.innerHTML = `
      <div><span class="label">FPS：</span>${info.fps}</div>
      <div><span class="label">座標：</span>X ${info.position.x.toFixed(1)} / Y ${info.position.y.toFixed(2)} / Z ${info.position.z.toFixed(1)}</div>
      <div><span class="label">地形：</span>${zoneLabel}</div>
      <div><span class="label">滑鼠：</span>${lockLabel}</div>
    `;
  }
}

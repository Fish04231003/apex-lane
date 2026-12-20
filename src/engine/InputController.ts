import { DEFAULT_KEYBINDS, KeyBindings } from '../game/Settings';
import { createEmptyCommand, UnitCommand } from '../game/types/Command';
import { clamp } from '../game/types/Team';

export type PointerLockCallback = (locked: boolean) => void;

/**
 * 玩家輸入控制器
 * 監聽鍵盤、滑鼠與 Pointer Lock，並將所有操作轉譯為標準化的 UnitCommand。
 * （已依正式對戰規則移除局內 1~5 即時換角快捷鍵）
 */
export class InputController {
  private readonly targetElement: HTMLElement;
  private readonly keys = new Set<string>();
  private readonly lockListeners = new Set<PointerLockCallback>();

  private locked = false;
  private active = false;
  private fallbackDragMode = false;
  private draggingLook = false;
  private yaw = 0; // 0 = 朝向 -Z（紅方基地）
  private pitch = -0.14; // 略微俯視的舒適越肩角度
  private readonly baseSensitivity = 0.0022;
  private sensitivityMult = 1.0;
  private keybinds: KeyBindings = { ...DEFAULT_KEYBINDS };
  private lockEngagedAt = 0;

  private primaryDown = false;
  private secondaryDown = false;
  private jumpQueued = false;
  private qQueued = false;
  private eQueued = false;
  private reloadQueued = false;

  private readonly minPitch = -1.05; // 約 -60°
  private readonly maxPitch = 1.15;  // 約 +66°

  constructor(targetElement: HTMLElement) {
    this.targetElement = targetElement;
    try {
      const saved = Number(window.localStorage.getItem('apex_lane_mouse_sens'));
      if (Number.isFinite(saved) && saved >= 0.3 && saved <= 2.5) {
        this.sensitivityMult = saved;
      }
    } catch {
      // ignore storage errors
    }
    this.bindEvents();
  }

  public getLiveAim(): { yaw: number; pitch: number } {
    return { yaw: this.yaw, pitch: this.pitch };
  }

  public getMouseSensitivityMult(): number {
    return this.sensitivityMult;
  }

  public setMouseSensitivityMult(mult: number): void {
    this.sensitivityMult = clamp(mult, 0.3, 2.5);
    try {
      window.localStorage.setItem('apex_lane_mouse_sens', this.sensitivityMult.toFixed(2));
    } catch {
      // ignore storage errors
    }
  }

  public setKeyBindings(binds: KeyBindings): void {
    this.keybinds = { ...binds };
    this.clearInputs();
  }

  /**
   * 請求原生滑鼠鎖定（Pointer Lock）。
   * - fromUserGesture = true：由玩家點擊按鈕觸發，若瀏覽器不支援才降級為拖曳視角。
   * - fromUserGesture = false：由多人 WebSocket「開局廣播」觸發，若被瀏覽器安全性擋下（尚未點擊），
   *   不會誤進漂浮游標模式，而是顯示「點擊畫面鎖定滑鼠」，玩家點一下畫面即刻原生鎖定！
   */
  public requestPointerLock(fromUserGesture = true): void {
    if (this.locked) return;

    const enterFallback = () => {
      if (this.locked) return;
      this.fallbackDragMode = true;
      this.active = true;
      this.notifyListeners();
    };

    const tryNativeLock = (useRaw: boolean) => {
      const el = this.targetElement as HTMLElement & {
        requestPointerLock?: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
      };
      if (!el.requestPointerLock) {
        enterFallback();
        return;
      }
      try {
        const maybePromise = useRaw
          ? el.requestPointerLock({ unadjustedMovement: true })
          : el.requestPointerLock();
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.catch((err: unknown) => {
            const errName = (err as { name?: string } | null)?.name ?? '';
            // 若瀏覽器不支援 unadjustedMovement 選項，立刻自動降級用標準原生 Pointer Lock！
            if (useRaw && (errName === 'NotSupportedError' || errName === 'TypeError')) {
              tryNativeLock(false);
              return;
            }
            if (!fromUserGesture || errName === 'NotAllowedError') {
              this.locked = false;
              this.active = false;
              this.fallbackDragMode = false;
              this.notifyListeners();
              return;
            }
            enterFallback();
          });
        }
      } catch {
        if (useRaw) {
          tryNativeLock(false);
        } else if (fromUserGesture) {
          enterFallback();
        } else {
          this.notifyListeners();
        }
      }
    };

    tryNativeLock(true);
  }

  public isLocked(): boolean {
    return this.active;
  }

  public isPointerLockNative(): boolean {
    return this.locked;
  }

  public isFallbackMode(): boolean {
    return this.active && this.fallbackDragMode;
  }

  public isTabHeld(): boolean {
    return this.keys.has(this.keybinds.scoreboard);
  }

  public onLockChange(cb: PointerLockCallback): () => void {
    this.lockListeners.add(cb);
    return () => this.lockListeners.delete(cb);
  }

  public releaseControl(): void {
    if (document.pointerLockElement === this.targetElement) {
      document.exitPointerLock?.();
    }
    this.locked = false;
    this.active = false;
    this.fallbackDragMode = false;
    this.clearInputs();
    this.notifyListeners();
  }

  public setInitialAim(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = clamp(pitch, this.minPitch, this.maxPitch);
  }

  /**
   * 產出當前幀的統一行動指令（由 GameLoop 在固定步長前呼叫）
   */
  public sampleCommand(): UnitCommand {
    if (!this.active) {
      const idle = createEmptyCommand();
      idle.aimYaw = this.yaw;
      idle.aimPitch = this.pitch;
      return idle;
    }

    let moveForward = 0;
    let moveRight = 0;
    if (this.keys.has(this.keybinds.moveForward)) moveForward += 1;
    if (this.keys.has(this.keybinds.moveBack)) moveForward -= 1;
    if (this.keys.has(this.keybinds.moveRight)) moveRight += 1;
    if (this.keys.has(this.keybinds.moveLeft)) moveRight -= 1;

    // 斜向移動正規化，避免對角線速度變快
    const mag = Math.hypot(moveForward, moveRight);
    if (mag > 1) {
      moveForward /= mag;
      moveRight /= mag;
    }

    const jump = this.jumpQueued || this.keys.has(this.keybinds.jump);
    const skillQ = this.qQueued || this.keys.has(this.keybinds.skillQ);
    const skillE = this.eQueued || this.keys.has(this.keybinds.skillE);
    const reload = this.reloadQueued || this.keys.has(this.keybinds.reload);
    this.jumpQueued = false;
    this.qQueued = false;
    this.eQueued = false;
    this.reloadQueued = false;

    return {
      moveForward,
      moveRight,
      jump,
      aimYaw: this.yaw,
      aimPitch: this.pitch,
      primary: this.primaryDown,
      secondary: this.secondaryDown,
      skillQ,
      skillE,
      reload,
    };
  }

  private clearInputs(): void {
    this.keys.clear();
    this.primaryDown = false;
    this.secondaryDown = false;
    this.jumpQueued = false;
    this.qQueued = false;
    this.eQueued = false;
    this.reloadQueued = false;
    this.draggingLook = false;
  }

  private notifyListeners(): void {
    for (const cb of this.lockListeners) {
      cb(this.active);
    }
  }

  private bindEvents(): void {
    document.addEventListener('pointerlockchange', () => {
      const nowLocked = document.pointerLockElement === this.targetElement;
      this.locked = nowLocked;
      if (nowLocked) {
        this.lockEngagedAt = performance.now();
        this.fallbackDragMode = false;
        this.active = true;
      } else if (!this.fallbackDragMode) {
        this.active = false;
        this.clearInputs();
      }
      this.notifyListeners();
    });

    document.addEventListener('pointerlockerror', () => {
      // 僅在沒有成功鎖定且已處於 active 時保留降級，不強制把未點擊畫面的多人玩家推進浮動游標模式
      if (!this.locked && this.fallbackDragMode) {
        this.active = true;
        this.notifyListeners();
      }
    });

    // 只要滑鼠在對局中點到遊戲畫布且尚未原生鎖定，立刻升級為真正的原生滑鼠鎖定！
    this.targetElement.addEventListener('mousedown', () => {
      if (this.active && this.fallbackDragMode && !this.locked) {
        try {
          const p = this.targetElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
          p?.catch?.(() => {});
        } catch {
          // 忽略，維持降級拖曳模式
        }
      }
    });

    window.addEventListener('blur', () => {
      this.clearInputs();
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }
      if (e.code === 'Escape' && this.fallbackDragMode) {
        this.active = false;
        this.fallbackDragMode = false;
        this.clearInputs();
        this.notifyListeners();
        return;
      }
      if (e.code === 'Space' || e.code === 'Tab' || e.code === this.keybinds.scoreboard) {
        e.preventDefault();
      }
      if (e.code === this.keybinds.jump && !this.keys.has(this.keybinds.jump)) {
        this.jumpQueued = true;
      }
      if (e.code === this.keybinds.skillQ && !this.keys.has(this.keybinds.skillQ)) {
        this.qQueued = true;
      }
      if (e.code === this.keybinds.skillE && !this.keys.has(this.keybinds.skillE)) {
        this.eQueued = true;
      }
      if (e.code === this.keybinds.reload && !this.keys.has(this.keybinds.reload)) {
        this.reloadQueued = true;
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (!this.locked && !this.draggingLook) return;
      // 僅過濾剛進入 Pointer Lock 前 55ms 的瀏覽器異常大尖峰，不丟棄高速甩槍！
      const justLocked = performance.now() - this.lockEngagedAt < 55;
      if (justLocked && (Math.abs(e.movementX) > 220 || Math.abs(e.movementY) > 220)) return;
      if (Math.abs(e.movementX) > 1200 || Math.abs(e.movementY) > 1200) return;

      const sens = this.baseSensitivity * this.sensitivityMult;
      this.yaw -= e.movementX * sens;
      this.pitch = clamp(
        this.pitch - e.movementY * sens,
        this.minPitch,
        this.maxPitch
      );
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (this.fallbackDragMode) {
        this.draggingLook = true;
      }
      if (e.button === 0) this.primaryDown = true;
      if (e.button === 2) this.secondaryDown = true;
    });

    window.addEventListener('mouseup', (e) => {
      this.draggingLook = false;
      if (e.button === 0) this.primaryDown = false;
      if (e.button === 2) this.secondaryDown = false;
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault();
    });
  }
}

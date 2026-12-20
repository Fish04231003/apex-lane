/**
 * 固定步長主迴圈（Fixed Timestep 60Hz 邏輯 + 瀏覽器垂直同步渲染）
 * 確保不同螢幕更新率（60Hz / 144Hz）下跳躍高度、物理速度與冷卻時間完全一致。
 */
export class GameLoop {
  private readonly fixedDt = 1 / 60;
  private readonly onFixedUpdate: (dt: number) => void;
  private readonly onRender: (dt: number, fps: number) => void;

  private running = false;
  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;

  private fpsCounterFrames = 0;
  private fpsCounterTimer = 0;
  private currentFps = 60;

  constructor(
    onFixedUpdate: (dt: number) => void,
    onRender: (dt: number, fps: number) => void
  ) {
    this.onFixedUpdate = onFixedUpdate;
    this.onRender = onRender;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  public stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // 防止切換分頁回來單幀 dt 過大造成穿牆
    const frameDt = Math.min(rawDt, 0.1);

    this.fpsCounterFrames += 1;
    this.fpsCounterTimer += rawDt;
    if (this.fpsCounterTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsCounterFrames / this.fpsCounterTimer);
      this.fpsCounterFrames = 0;
      this.fpsCounterTimer = 0;
    }

    this.accumulator += frameDt;
    let subSteps = 0;
    while (this.accumulator >= this.fixedDt && subSteps < 5) {
      this.onFixedUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
      subSteps += 1;
    }

    this.onRender(frameDt, this.currentFps);
    this.rafId = requestAnimationFrame(this.tick);
  };
}

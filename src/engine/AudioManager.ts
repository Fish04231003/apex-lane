import { Vec3 } from '../game/types/Team';

/**
 * 次世代 Web Audio API 多層次程式合成音效引擎
 * 內建 DynamicsCompressor 動態壓縮器（永不破音）＋ 3D 距離空間衰減（聽見周圍所有敵我開火與大招！）＋ 白噪音濾波管線。
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterVolume = 0.85;
  private muted = false;
  private listenerPos: Vec3 = { x: 0, y: 1.7, z: 0 };
  private spatialGainScale = 1.0;

  public setListenerPosition(pos: Vec3): void {
    this.listenerPos = { x: pos.x, y: pos.y + 1.5, z: pos.z };
  }

  /**
   * 3D 空間環境音效包裝器：依發聲點與玩家距離平滑衰減音量，讓戰場上所有隊友與敵人的槍聲、揮砍、爆炸與大招都身歷其境！
   */
  public playSpatial(sourcePos: Vec3, maxDist: number, playFn: () => void): void {
    if (this.muted || this.masterVolume <= 0.001) return;
    const d = Math.hypot(
      sourcePos.x - this.listenerPos.x,
      sourcePos.y - this.listenerPos.y,
      sourcePos.z - this.listenerPos.z
    );
    if (d >= maxDist) return;
    const atten = Math.pow(1 - d / maxDist, 1.55) * 0.62;
    if (atten < 0.025) return;
    const prev = this.spatialGainScale;
    this.spatialGainScale = atten;
    try {
      playFn();
    } finally {
      this.spatialGainScale = prev;
    }
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public getSharedContext(): AudioContext | null {
    return this.ensureContext(true);
  }

  private ensureContext(ignoreMute = false): AudioContext | null {
    if (!ignoreMute && (this.muted || this.masterVolume <= 0.001)) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      // 動態壓縮器：多人混戰同時爆十幾個技能也不會爆音刺耳！
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      // 預生成 1 秒立體白噪音 Buffer（供槍聲、爆炸、破風、閃電、腳步反覆重用，零 GC 負擔）
      const sampleRate = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sampleRate, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private out(ctx: AudioContext): AudioNode {
    const dest = this.masterGain ?? ctx.destination;
    if (this.spatialGainScale >= 0.995) return dest;
    const spatialNode = ctx.createGain();
    spatialNode.gain.value = this.spatialGainScale;
    spatialNode.connect(dest);
    return spatialNode;
  }

  private playFilteredNoise(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    gainPeak: number,
    q = 1.0
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + duration);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gainPeak, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter).connect(g).connect(this.out(ctx));
    src.start(startTime, Math.random() * 0.4, duration + 0.02);
  }

  public unlock(): void {
    this.ensureContext(true);
  }

  /**
   * 左輪／快槍真實感擊發聲（清脆火藥爆裂＋金屬撞針＋紮實胸口低衝擊）
   */
  public playLaserShot(overdrive = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. 火藥爆裂中頻噪音衝擊
    this.playFilteredNoise(
      ctx,
      now,
      overdrive ? 0.085 : 0.13,
      'bandpass',
      overdrive ? 2400 : 1850,
      overdrive ? 650 : 380,
      overdrive ? 0.22 : 0.28,
      1.1
    );

    // 2. 金屬槍管共鳴＋低頻胸口衝擊
    const body = ctx.createOscillator();
    const bodyG = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(overdrive ? 360 : 280, now);
    body.frequency.exponentialRampToValueAtTime(62, now + 0.09);
    bodyG.gain.setValueAtTime(overdrive ? 0.18 : 0.24, now);
    bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    body.connect(bodyG).connect(this.out(ctx));
    body.start(now);
    body.stop(now + 0.11);

    // 3. 左輪撞針清脆金屬瞬態
    const snap = ctx.createOscillator();
    const snapG = ctx.createGain();
    snap.type = 'square';
    snap.frequency.setValueAtTime(overdrive ? 2600 : 2100, now);
    snap.frequency.exponentialRampToValueAtTime(720, now + 0.025);
    snapG.gain.setValueAtTime(0.08, now);
    snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    snap.connect(snapG).connect(this.out(ctx));
    snap.start(now);
    snap.stop(now + 0.032);
  }

  /**
   * 鷹眼死眼／重型貫穿射擊（音爆裂空＋重低音震撼）
   */
  public playSniperBeam(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playFilteredNoise(ctx, now, 0.26, 'bandpass', 3200, 320, 0.34, 0.85);

    const whip = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();
    whip.type = 'sawtooth';
    whip.frequency.setValueAtTime(1450, now);
    whip.frequency.exponentialRampToValueAtTime(125, now + 0.28);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.34);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    whip.connect(gain);
    sub.connect(gain);
    gain.connect(this.out(ctx));
    whip.start(now);
    sub.start(now);
    whip.stop(now + 0.36);
    sub.stop(now + 0.36);
  }

  /**
   * 近戰揮砍／重鎚揮舞（空氣破風聲＋冷鋒金屬鳴響或重裝低吟）
   */
  public playMeleeSwing(heavy = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 破風噪音掃頻
    this.playFilteredNoise(
      ctx,
      now,
      heavy ? 0.24 : 0.12,
      'bandpass',
      heavy ? 520 : 1900,
      heavy ? 120 : 520,
      heavy ? 0.26 : 0.18,
      heavy ? 1.4 : 2.0
    );

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = heavy ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(heavy ? 195 : 540, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 54 : 180, now + (heavy ? 0.2 : 0.095));
    gain.gain.setValueAtTime(heavy ? 0.2 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.22 : 0.105));
    osc.connect(gain).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.23);
  }

  /**
   * 能量盾格擋（清脆力場金屬彈開＋高頻護盾漣漪）
   */
  public playShieldBlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, now, 0.08, 'highpass', 2400, 1400, 0.12, 1.2);
    [680, 1020].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.45, now + 0.09);
      gain.gain.setValueAtTime(i === 0 ? 0.11 : 0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain).connect(this.out(ctx));
      osc.start(now);
      osc.stop(now + 0.13);
    });
  }

  /**
   * 法術／寒冰施放（空靈雙和聲晶鈴＋微光氣流）
   */
  public playMagicCast(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, now, 0.18, 'highpass', 3200, 6000, 0.07, 1.5);
    [520, 780].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.02);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.72, now + 0.18);
      gain.gain.setValueAtTime(idx === 0 ? 0.11 : 0.07, now + idx * 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      osc.connect(gain).connect(this.out(ctx));
      osc.start(now + idx * 0.02);
      osc.stop(now + 0.22);
    });
  }

  /**
   * 聖光治療清脆和弦
   */
  public playHealChime(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t0 = now + i * 0.04;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.075, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26);
      osc.connect(gain).connect(this.out(ctx));
      osc.start(t0);
      osc.stop(t0 + 0.28);
    });
  }

  /**
   * 命中確認（清脆打擊點，暴擊帶高頻金屬共鳴）
   */
  public playHitConfirm(crit = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = crit ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(crit ? 1760 : 1280, now);
    osc.frequency.exponentialRampToValueAtTime(crit ? 960 : 720, now + 0.065);
    gain.gain.setValueAtTime(crit ? 0.13 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /**
   * 玩家自身受傷回饋音（低頻悶擊＋依傷害比例加深警訊感）
   */
  public playDamageTaken(damageRatio: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const intensity = Math.min(1, Math.max(0.25, damageRatio * 2.8));

    this.playFilteredNoise(ctx, now, 0.11, 'lowpass', 620, 140, 0.22 * intensity, 0.8);
    const thud = ctx.createOscillator();
    const g = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(125 + intensity * 40, now);
    thud.frequency.exponentialRampToValueAtTime(42, now + 0.13);
    g.gain.setValueAtTime(0.22 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    thud.connect(g).connect(this.out(ctx));
    thud.start(now);
    thud.stop(now + 0.15);
  }

  /**
   * 手動／自動換彈機械咔嚓聲（開始退彈 vs 完成上膛）
   */
  public playReloadClick(finished = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (!finished) {
      this.playFilteredNoise(ctx, now, 0.045, 'bandpass', 2200, 1100, 0.12, 2.5);
      const click = ctx.createOscillator();
      const g = ctx.createGain();
      click.type = 'square';
      click.frequency.setValueAtTime(640, now);
      click.frequency.exponentialRampToValueAtTime(280, now + 0.04);
      g.gain.setValueAtTime(0.06, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      click.connect(g).connect(this.out(ctx));
      click.start(now);
      click.stop(now + 0.05);
    } else {
      // 上膛兩段清脆「咔—嗒」金屬鎖定音
      [0, 0.06].forEach((offset, idx) => {
        this.playFilteredNoise(ctx, now + offset, 0.04, 'highpass', idx === 0 ? 1800 : 2800, 1200, 0.13, 2.0);
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(idx === 0 ? 820 : 1260, now + offset);
        o.frequency.exponentialRampToValueAtTime(idx === 0 ? 520 : 940, now + offset + 0.045);
        g.gain.setValueAtTime(0.08, now + offset);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
        o.connect(g).connect(this.out(ctx));
        o.start(now + offset);
        o.stop(now + offset + 0.055);
      });
    }
  }

  /**
   * 輕巧真實戰靴腳步聲（高台金屬板偏清脆、一般地面偏沉穩，絕不吵耳）
   */
  public playFootstep(onHighGround = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchJitter = 0.88 + Math.random() * 0.24;
    this.playFilteredNoise(
      ctx,
      now,
      0.045,
      onHighGround ? 'bandpass' : 'lowpass',
      (onHighGround ? 1100 : 380) * pitchJitter,
      (onHighGround ? 420 : 110) * pitchJitter,
      onHighGround ? 0.055 : 0.065,
      onHighGround ? 2.2 : 0.9
    );
  }

  /**
   * 跳躍落地沉實音效
   */
  public playLandThud(impactSpeed = 8): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = Math.min(1, Math.max(0.35, impactSpeed / 14));
    this.playFilteredNoise(ctx, now, 0.09, 'lowpass', 320, 85, 0.14 * scale, 0.8);
    const sub = ctx.createOscillator();
    const g = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.09);
    g.gain.setValueAtTime(0.12 * scale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    sub.connect(g).connect(this.out(ctx));
    sub.start(now);
    sub.stop(now + 0.11);
  }

  /**
   * 玩家自身陣亡震撼低頻音效
   */
  public playPlayerDeath(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, now, 0.45, 'lowpass', 540, 80, 0.25, 0.8);

    const sub = ctx.createOscillator();
    const g = ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(210, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.65);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    sub.connect(g).connect(this.out(ctx));
    sub.start(now);
    sub.stop(now + 0.75);

    const chime = ctx.createOscillator();
    const cg = ctx.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(440, now + 0.04);
    chime.frequency.exponentialRampToValueAtTime(165, now + 0.52);
    cg.gain.setValueAtTime(0.14, now + 0.04);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    chime.connect(cg).connect(this.out(ctx));
    chime.start(now + 0.04);
    chime.stop(now + 0.58);
  }

  /**
   * E 終極大招震撼開啟音效（重低音衝擊＋氣浪噪音＋史詩上升和弦！）
   */
  public playUltimateActivate(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playFilteredNoise(ctx, now, 0.48, 'bandpass', 420, 2600, 0.2, 1.2);

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.58);
    subGain.gain.setValueAtTime(0.28, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
    sub.connect(subGain).connect(this.out(ctx));
    sub.start(now);
    sub.stop(now + 0.64);

    [293.66, 369.99, 440, 587.33].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1800, now);
      const t0 = now + idx * 0.045;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.08, t0 + 0.45);
      g.gain.setValueAtTime(0.065, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
      osc.connect(filter).connect(g).connect(this.out(ctx));
      osc.start(t0);
      osc.stop(t0 + 0.52);
    });
  }

  /**
   * 鷹眼 E「死眼鎖定」專屬史詩西部對決音效（荒野風笛口哨＋左輪轉輪上膛咔咔聲＋低沉對決鐘響！）
   */
  public playDeadeyeActivate(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. 荒野風聲呼嘯
    this.playFilteredNoise(ctx, now, 1.05, 'bandpass', 650, 1450, 0.16, 2.6);

    // 2. 低沉決鬥銅鐘共鳴（正午時分氛圍！）
    [146.83, 220, 293.66].forEach((freq, i) => {
      const bell = ctx.createOscillator();
      const bg = ctx.createGain();
      bell.type = i === 0 ? 'sine' : 'triangle';
      bell.frequency.setValueAtTime(freq, now);
      bg.gain.setValueAtTime(i === 0 ? 0.24 : 0.09, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
      bell.connect(bg).connect(this.out(ctx));
      bell.start(now);
      bell.stop(now + 1.38);
    });

    // 3. 經典西部口哨滑音（A5 -> C6 -> A5 -> G5）
    const whistle = ctx.createOscillator();
    const wg = ctx.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(880, now + 0.08);
    whistle.frequency.exponentialRampToValueAtTime(1046.5, now + 0.34);
    whistle.frequency.exponentialRampToValueAtTime(880, now + 0.58);
    whistle.frequency.exponentialRampToValueAtTime(784, now + 0.92);
    wg.gain.setValueAtTime(0.001, now + 0.08);
    wg.gain.linearRampToValueAtTime(0.11, now + 0.18);
    wg.gain.setValueAtTime(0.09, now + 0.65);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    whistle.connect(wg).connect(this.out(ctx));
    whistle.start(now + 0.08);
    whistle.stop(now + 1.08);

    // 4. 左輪轉輪高速旋轉 6 聲「咔咔咔咔咔咔」上膛金屬聲！
    for (let i = 0; i < 6; i++) {
      const ct = now + 0.12 + i * 0.055;
      this.playFilteredNoise(ctx, ct, 0.025, 'highpass', 3000, 1800, 0.11, 2.2);
      const tick = ctx.createOscillator();
      const tg = ctx.createGain();
      tick.type = 'square';
      tick.frequency.setValueAtTime(1400 + i * 95, ct);
      tg.gain.setValueAtTime(0.05, ct);
      tg.gain.exponentialRampToValueAtTime(0.001, ct + 0.028);
      tick.connect(tg).connect(this.out(ctx));
      tick.start(ct);
      tick.stop(ct + 0.03);
    }
  }

  /**
   * 鷹眼死眼鎖定到新目標時的清脆紅色鎖定提示音
   */
  public playDeadeyeLockTick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(1760, now + 0.08);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /**
   * 鷹眼死眼 3 秒滿拔槍齊射震撼音爆（金屬鞭響＋重砲級爆裂！）
   */
  public playDeadeyeFire(shots = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const count = Math.min(5, Math.max(1, shots));
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.075;
      this.playFilteredNoise(ctx, t, 0.28, 'bandpass', 2800, 260, 0.34, 0.8);
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sawtooth';
      sub.frequency.setValueAtTime(220, t);
      sub.frequency.exponentialRampToValueAtTime(38, t + 0.28);
      sg.gain.setValueAtTime(0.24, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      sub.connect(sg).connect(this.out(ctx));
      sub.start(t);
      sub.stop(t + 0.34);
    }
  }

  public playLevelUp(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
      osc.connect(g).connect(this.out(ctx));
      osc.start(t0);
      osc.stop(t0 + 0.34);
    });
  }

  public playJumpPad(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, now, 0.22, 'bandpass', 480, 2200, 0.14, 1.4);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.24);
    g.gain.setValueAtTime(0.13, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.28);
  }

  /**
   * 爽快擊殺確認音效（連殺次數越高，音調越高昂！）
   */
  public playKillConfirm(streakCount = 1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitchBoost = Math.pow(1.08, Math.min(4, Math.max(0, streakCount - 1)));

    [660 * pitchBoost, 987.77 * pitchBoost].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t0 + 0.16);
      g.gain.setValueAtTime(0.16, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      osc.connect(g).connect(this.out(ctx));
      osc.start(t0);
      osc.stop(t0 + 0.26);
    });

    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    subG.gain.setValueAtTime(0.18, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    sub.connect(subG).connect(this.out(ctx));
    sub.start(now);
    sub.stop(now + 0.26);
  }

  /**
   * 霰彈／火箭筒重型爆轟音效（寬頻低通火藥轟鳴＋超低音震波）
   */
  public playShotgunBlast(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playFilteredNoise(ctx, now, 0.28, 'lowpass', 1800, 160, 0.36, 0.7);

    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.2);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    sub.connect(g);
    g.connect(this.out(ctx));
    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.27);
    sub.stop(now + 0.27);
  }

  /**
   * 雷鳴高壓電流劈啪聲（高頻電弧噪音＋鋸齒閃電掃頻）
   */
  public playLightningZap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playFilteredNoise(ctx, now, 0.14, 'highpass', 3600, 1400, 0.18, 1.8);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.13);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g).connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /**
   * 律動 DJ 節奏重低音＋電子和弦（超帶感街頭電音風格！）
   */
  public playSonicPulse(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // 808 重低音下潛
    const bass = ctx.createOscillator();
    const bg = ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(165, now);
    bass.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    bg.gain.setValueAtTime(0.22, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    bass.connect(bg).connect(this.out(ctx));
    bass.start(now);
    bass.stop(now + 0.25);

    // 潮流電子三和弦 Swell
    [329.63, 440, 587.33].forEach((freq) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.18);
      g.gain.setValueAtTime(0.065, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g).connect(this.out(ctx));
      osc.start(now);
      osc.stop(now + 0.25);
    });
  }
}

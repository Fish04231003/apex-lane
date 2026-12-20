import { AudioManager } from './AudioManager';

export type MusicTrack = 'silent' | 'menu' | 'combat' | 'intense' | 'victory' | 'defeat';

const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

// 主介面活潑大調電音和弦進行（Fmaj7 -> G6 -> Em7 -> Am7，明亮輕快有活力！）
const MENU_CHORDS = [
  { root: 41, notes: [53, 57, 60, 64] }, // Fmaj7
  { root: 43, notes: [55, 59, 62, 64] }, // G6
  { root: 40, notes: [52, 55, 59, 62] }, // Em7
  { root: 45, notes: [57, 60, 64, 67] }, // Am7
];

const MENU_MELODY: Array<number | null> = [
  76, null, 79, null, 81, null, 79, 76,
  74, null, 76, null, 79, null, null, null,
  76, null, 79, null, 83, null, 81, 79,
  76, 74, 72, null, 74, null, null, null,
];

// D 小調實戰熱血和弦進行：Dm -> Bb -> F -> C
const CHORD_PROGRESSION = [
  { root: 38, notes: [50, 57, 62, 65, 69] }, // Dm9
  { root: 34, notes: [46, 53, 58, 62, 65] }, // Bbmaj7
  { root: 41, notes: [53, 57, 60, 64, 69] }, // Fmaj7
  { root: 36, notes: [48, 55, 60, 62, 67] }, // Csus2
];

const COMBAT_MELODY: Array<number | null> = [
  74, null, 77, null, 76, 74, 72, null,
  69, null, 72, null, 74, null, null, null,
  77, null, 79, null, 81, 79, 77, null,
  76, null, 74, 72, 74, null, null, null,
];

/**
 * 動態 Web Audio 程式合成背景音樂引擎（零外部音檔、Lookahead 精準排程、依戰況即時切換熱血與加時變奏！）
 */
export class MusicManager {
  private readonly audio: AudioManager;
  private musicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.52;
  private track: MusicTrack = 'menu';
  private unlocked = false;

  private schedulerId: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;

  constructor(audio: AudioManager) {
    this.audio = audio;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    const ctx = this.audio.getSharedContext();
    if (this.musicGain && ctx) {
      this.musicGain.gain.setTargetAtTime(this.volume * 0.42, ctx.currentTime, 0.08);
    }
  }

  public unlock(): void {
    if (this.unlocked) return;
    const ctx = this.audio.getSharedContext();
    if (!ctx) return;
    this.unlocked = true;
    this.ensureNodes(ctx);
    this.startLoop(ctx);
  }

  public setTrack(next: MusicTrack): void {
    if (this.track === next) return;
    const prev = this.track;
    this.track = next;

    const ctx = this.unlocked ? this.audio.getSharedContext() : null;
    if (!ctx) return;
    this.ensureNodes(ctx);

    if (next === 'victory' || next === 'defeat') {
      this.playResultFanfare(ctx, next === 'victory');
    } else if (prev === 'victory' || prev === 'defeat' || prev === 'silent') {
      this.stepIndex = 0;
      this.nextStepTime = ctx.currentTime + 0.08;
    }
  }

  private ensureNodes(ctx: AudioContext): void {
    if (!this.musicGain) {
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = this.volume * 0.42;
      this.musicGain.connect(ctx.destination);
    }
    if (!this.noiseBuffer) {
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
  }

  private startLoop(ctx: AudioContext): void {
    if (this.schedulerId !== null) return;
    this.nextStepTime = ctx.currentTime + 0.1;
    this.stepIndex = 0;
    this.schedulerId = window.setInterval(() => {
      this.tickScheduler();
    }, 90);
  }

  private tickScheduler(): void {
    if (!this.unlocked || this.volume <= 0.005) return;
    if (this.track === 'silent' || this.track === 'victory' || this.track === 'defeat') return;

    const ctx = this.audio.getSharedContext();
    if (!ctx || ctx.state !== 'running') return;
    this.ensureNodes(ctx);

    const bpm = this.track === 'menu' ? 112 : this.track === 'intense' ? 136 : 124;
    const sixteenthSec = 60 / bpm / 4;

    if (this.nextStepTime < ctx.currentTime - 0.3) {
      this.nextStepTime = ctx.currentTime + 0.05;
    }

    while (this.nextStepTime < ctx.currentTime + 0.24) {
      this.scheduleStep(ctx, this.stepIndex, this.nextStepTime, sixteenthSec);
      this.nextStepTime += sixteenthSec;
      this.stepIndex = (this.stepIndex + 1) % 64;
    }
  }

  private scheduleStep(ctx: AudioContext, step: number, t: number, stepSec: number): void {
    const bar = Math.floor(step / 16) % CHORD_PROGRESSION.length;
    const beatStep = step % 16;
    const chord = CHORD_PROGRESSION[bar];

    if (this.track === 'menu') {
      // 主介面／大廳：活潑明亮陽光大調電音（輕快跳動旋律＋彈性貝斯＋清爽節拍！）
      const mChord = MENU_CHORDS[bar % MENU_CHORDS.length];
      if (beatStep === 0) {
        this.playPadChord(ctx, mChord.notes, t, stepSec * 15, 0.085, 1950);
      }
      // 彈性輕快貝斯（1、4、7、11、14 拍跳動）
      if (beatStep === 0 || beatStep === 6 || beatStep === 8 || beatStep === 14) {
        this.playSubBass(ctx, mChord.root + (beatStep === 14 ? 12 : 0), t, stepSec * 2.2, 0.14);
      }
      // 輕快泡泡鼓點
      if (beatStep === 0 || beatStep === 8) {
        this.playKick(ctx, t, 0.14);
      }
      if (beatStep === 4 || beatStep === 12) {
        this.playHiHat(ctx, t, 0.048);
      }
      if (beatStep % 2 === 1) {
        this.playHiHat(ctx, t, 0.022);
      }
      // 活潑明亮馬林巴感主旋律＋閃亮大調伴奏琶音
      const melNote = MENU_MELODY[step % MENU_MELODY.length];
      if (melNote !== null) {
        this.playPluck(ctx, melNote, t, stepSec * 2.3, 0.095, 3600);
      } else if (beatStep % 4 === 2) {
        const sparkle = mChord.notes[(beatStep / 2) % mChord.notes.length] + 12;
        this.playPluck(ctx, sparkle, t, stepSec * 1.4, 0.05, 3000);
      }
      return;
    }

    // 實戰模式（combat / intense）：熱血電子搖滾節奏＋動感貝斯線＋科技旋律
    const isIntense = this.track === 'intense';

    // 1. 鋪底氛圍和弦（每小節第一拍）
    if (beatStep === 0) {
      this.playPadChord(
        ctx,
        chord.notes.slice(0, 3),
        t,
        stepSec * 15.5,
        isIntense ? 0.075 : 0.06,
        isIntense ? 1400 : 1050
      );
    }

    // 2. 808 底鼓 Kick（四拍穩推，高潮加切分雙踏！）
    if (
      beatStep === 0 ||
      beatStep === 4 ||
      beatStep === 8 ||
      beatStep === 12 ||
      (isIntense && (beatStep === 10 || beatStep === 14))
    ) {
      this.playKick(ctx, t, isIntense ? 0.26 : 0.21);
    }

    // 3. 軍鼓 Snare（第 2、4 拍）
    if (beatStep === 4 || beatStep === 12) {
      this.playSnare(ctx, t, isIntense ? 0.14 : 0.11);
    }

    // 4. 踩鈸 Hi-Hat（戰鬥 8 分音符，高潮 16 分音符高速催動！）
    if (isIntense || beatStep % 2 === 0) {
      const accentHat = beatStep % 4 === 2;
      this.playHiHat(ctx, t, accentHat ? 0.065 : 0.036);
    }

    // 5. 律動推動貝斯（16 分切分八度跳躍）
    if (beatStep % 2 === 0) {
      const octShift = beatStep % 4 === 2 ? 12 : 0;
      this.playSynthBass(ctx, chord.root + octShift, t, stepSec * 1.75, isIntense ? 0.16 : 0.13);
    }

    // 6. 戰術科技主旋律（雙小節循環）
    const melIdx = step % COMBAT_MELODY.length;
    const melNote = COMBAT_MELODY[melIdx];
    if (melNote !== null && (isIntense || bar % 2 === 0)) {
      this.playPluck(
        ctx,
        isIntense ? melNote + 12 : melNote,
        t,
        stepSec * 2.2,
        isIntense ? 0.08 : 0.065,
        isIntense ? 3400 : 2400
      );
    }
  }

  private playPadChord(
    ctx: AudioContext,
    notes: number[],
    t: number,
    dur: number,
    gainVal: number,
    cutoff: number
  ): void {
    if (!this.musicGain) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.18);
    g.gain.setValueAtTime(gainVal * 0.88, t + Math.max(0.2, dur - 0.25));
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);

    filter.connect(g).connect(this.musicGain);

    for (const midi of notes) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToHz(midi), t);
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  private playSubBass(ctx: AudioContext, midi: number, t: number, dur: number, gainVal: number): void {
    if (!this.musicGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToHz(midi), t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this.musicGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private playSynthBass(ctx: AudioContext, midi: number, t: number, dur: number, gainVal: number): void {
    if (!this.musicGain) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToHz(midi), t);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, t);
    filter.frequency.exponentialRampToValueAtTime(190, t + dur);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(filter).connect(g).connect(this.musicGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private playPluck(
    ctx: AudioContext,
    midi: number,
    t: number,
    dur: number,
    gainVal: number,
    cutoff: number
  ): void {
    if (!this.musicGain) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToHz(midi), t);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(520, t + dur);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(filter).connect(g).connect(this.musicGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private playKick(ctx: AudioContext, t: number, gainVal: number): void {
    if (!this.musicGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g).connect(this.musicGain);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  private playSnare(ctx: AudioContext, t: number, gainVal: number): void {
    if (!this.musicGain || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(filter).connect(g).connect(this.musicGain);
    src.start(t, 0, 0.13);
  }

  private playHiHat(ctx: AudioContext, t: number, gainVal: number): void {
    if (!this.musicGain || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    src.connect(filter).connect(g).connect(this.musicGain);
    src.start(t, 0, 0.05);
  }

  private playResultFanfare(ctx: AudioContext, isWin: boolean): void {
    if (!this.musicGain || this.volume <= 0.005) return;
    const now = ctx.currentTime + 0.04;
    const seq = isWin
      ? [62, 66, 69, 74, 78] // 輝煌 D 大調凱旋上升號角
      : [62, 60, 57, 53, 50]; // 悲壯小調落幕
    seq.forEach((midi, idx) => {
      const t0 = now + idx * 0.13;
      const dur = idx === seq.length - 1 ? 1.4 : 0.35;
      this.playPadChord(ctx, [midi, midi - 12], t0, dur, isWin ? 0.16 : 0.13, isWin ? 2400 : 1100);
    });
  }
}

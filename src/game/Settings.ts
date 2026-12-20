import { clamp } from './types/Team';

export type KeybindAction =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'skillQ'
  | 'skillE'
  | 'reload'
  | 'scoreboard'
  | 'toggleMinimap';

export type KeyBindings = Record<KeybindAction, string>;

export interface GameSettings {
  mouseSensitivity: number;
  masterVolume: number;
  musicVolume: number;
  screenShakeEnabled: boolean;
  lowHpVignetteEnabled: boolean;
  damageCounterEnabled: boolean;
  keybinds: KeyBindings;
}

export const KEYBIND_LABELS: Record<KeybindAction, string> = {
  moveForward: '向前移動',
  moveBack: '向後倒退',
  moveLeft: '向左平移',
  moveRight: '向右平移',
  jump: '跳躍 / 觀戰切換',
  skillQ: '技能 1（預設 Q）',
  skillE: '終極大招（預設 E）',
  reload: '手動換彈（預設 R）',
  scoreboard: '查看戰績板（按住）',
  toggleMinimap: '開關左上小地圖（預設 M）',
};

export const KEYBIND_ORDER: KeybindAction[] = [
  'moveForward',
  'moveBack',
  'moveLeft',
  'moveRight',
  'jump',
  'skillQ',
  'skillE',
  'reload',
  'scoreboard',
  'toggleMinimap',
];

export const DEFAULT_KEYBINDS: KeyBindings = {
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  jump: 'Space',
  skillQ: 'KeyQ',
  skillE: 'KeyE',
  reload: 'KeyR',
  scoreboard: 'Tab',
  toggleMinimap: 'KeyM',
};

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 1.0,
  masterVolume: 0.85,
  musicVolume: 0.52,
  screenShakeEnabled: true,
  lowHpVignetteEnabled: true,
  damageCounterEnabled: true,
  keybinds: { ...DEFAULT_KEYBINDS },
};

const STORAGE_KEY = 'apex_lane_settings_v1';
const LEGACY_SENS_KEY = 'apex_lane_mouse_sens';

/**
 * 將瀏覽器 KeyboardEvent.code 轉為簡短直覺的鍵位標籤（HUD 技能欄與設定中心共用）
 */
export function formatKeyCodeLabel(code: string): string {
  if (!code) return '?';
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  const map: Record<string, string> = {
    Space: 'Space',
    Tab: 'Tab',
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'L-Ctrl',
    ControlRight: 'R-Ctrl',
    AltLeft: 'L-Alt',
    AltRight: 'R-Alt',
    CapsLock: 'Caps',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };
  return map[code] ?? code;
}

export type SettingsListener = (settings: GameSettings) => void;

/**
 * 統一遊戲設定管理中心（自動讀寫 localStorage，即時廣播給輸入、音效、鏡頭與 HUD）
 */
export class SettingsManager {
  private settings: GameSettings;
  private readonly listeners = new Set<SettingsListener>();

  constructor() {
    this.settings = this.load();
  }

  public get(): GameSettings {
    return {
      ...this.settings,
      keybinds: { ...this.settings.keybinds },
    };
  }

  public subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public update(partial: Partial<Omit<GameSettings, 'keybinds'>>): void {
    this.settings = {
      ...this.settings,
      ...partial,
      mouseSensitivity: clamp(
        partial.mouseSensitivity ?? this.settings.mouseSensitivity,
        0.3,
        2.5
      ),
      masterVolume: clamp(
        partial.masterVolume ?? this.settings.masterVolume,
        0,
        1
      ),
      musicVolume: clamp(
        partial.musicVolume ?? this.settings.musicVolume,
        0,
        1
      ),
    };
    this.save();
    this.notify();
  }

  public setKeybind(action: KeybindAction, code: string): void {
    if (!code || code === 'Escape') return;
    const nextBinds: KeyBindings = { ...this.settings.keybinds };
    // 若其他動作原本使用相同按鍵，自動互換避免兩動作撞鍵！
    const prevCode = nextBinds[action];
    for (const k of KEYBIND_ORDER) {
      if (k !== action && nextBinds[k] === code) {
        nextBinds[k] = prevCode;
      }
    }
    nextBinds[action] = code;
    this.settings = {
      ...this.settings,
      keybinds: nextBinds,
    };
    this.save();
    this.notify();
  }

  public resetDefaults(): void {
    this.settings = {
      ...DEFAULT_SETTINGS,
      keybinds: { ...DEFAULT_KEYBINDS },
    };
    this.save();
    this.notify();
  }

  private notify(): void {
    const snap = this.get();
    for (const cb of this.listeners) {
      cb(snap);
    }
  }

  private load(): GameSettings {
    const fallback: GameSettings = {
      ...DEFAULT_SETTINGS,
      keybinds: { ...DEFAULT_KEYBINDS },
    };
    try {
      const legacySens = Number(window.localStorage.getItem(LEGACY_SENS_KEY));
      if (Number.isFinite(legacySens) && legacySens >= 0.3 && legacySens <= 2.5) {
        fallback.mouseSensitivity = legacySens;
      }
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      const mergedBinds: KeyBindings = { ...DEFAULT_KEYBINDS };
      if (parsed.keybinds && typeof parsed.keybinds === 'object') {
        for (const k of KEYBIND_ORDER) {
          const v = (parsed.keybinds as Record<string, unknown>)[k];
          if (typeof v === 'string' && v.length > 0 && v !== 'Escape') {
            mergedBinds[k] = v;
          }
        }
      }
      return {
        mouseSensitivity: clamp(
          typeof parsed.mouseSensitivity === 'number'
            ? parsed.mouseSensitivity
            : fallback.mouseSensitivity,
          0.3,
          2.5
        ),
        masterVolume: clamp(
          typeof parsed.masterVolume === 'number'
            ? parsed.masterVolume
            : fallback.masterVolume,
          0,
          1
        ),
        musicVolume: clamp(
          typeof parsed.musicVolume === 'number'
            ? parsed.musicVolume
            : fallback.musicVolume,
          0,
          1
        ),
        screenShakeEnabled:
          typeof parsed.screenShakeEnabled === 'boolean'
            ? parsed.screenShakeEnabled
            : fallback.screenShakeEnabled,
        lowHpVignetteEnabled:
          typeof parsed.lowHpVignetteEnabled === 'boolean'
            ? parsed.lowHpVignetteEnabled
            : fallback.lowHpVignetteEnabled,
        damageCounterEnabled:
          typeof parsed.damageCounterEnabled === 'boolean'
            ? parsed.damageCounterEnabled
            : fallback.damageCounterEnabled,
        keybinds: mergedBinds,
      };
    } catch {
      return fallback;
    }
  }

  private save(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
      window.localStorage.setItem(
        LEGACY_SENS_KEY,
        this.settings.mouseSensitivity.toFixed(2)
      );
    } catch {
      // ignore storage errors
    }
  }
}

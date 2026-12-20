import {
  formatKeyCodeLabel,
  GameSettings,
  KEYBIND_LABELS,
  KEYBIND_ORDER,
  KeybindAction,
  SettingsManager,
} from '../game/Settings';

/**
 * 完整遊戲設定中心（手感、音效、視覺回饋開關 ＋ 互動式自訂按鍵綁定，支援從主介面與 ESC 暫停開啟！）
 */
export class SettingsModalUI {
  private readonly backdropEl: HTMLDivElement;
  private readonly settingsManager: SettingsManager;
  private readonly onCloseCb?: () => void;

  private readonly sensInputEl: HTMLInputElement;
  private readonly sensValEl: HTMLElement;
  private readonly volInputEl: HTMLInputElement;
  private readonly volValEl: HTMLElement;
  private readonly musicVolInputEl: HTMLInputElement;
  private readonly musicVolValEl: HTMLElement;
  private readonly shakeToggleEl: HTMLInputElement;
  private readonly lowHpToggleEl: HTMLInputElement;
  private readonly dmgCounterToggleEl: HTMLInputElement;
  private readonly keybindListEl: HTMLDivElement;
  private readonly listenHintEl: HTMLDivElement;

  private listeningAction: KeybindAction | null = null;
  private isOpen = false;

  constructor(
    root: HTMLElement,
    settingsManager: SettingsManager,
    onClose?: () => void
  ) {
    this.settingsManager = settingsManager;
    this.onCloseCb = onClose;

    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'settings-modal-backdrop hidden';
    this.backdropEl.innerHTML = `
      <div class="settings-modal-card">
        <div class="sm-head">
          <div>
            <div class="p1-badge">SETTINGS CENTER</div>
            <h2>⚙ 遊戲設定中心</h2>
          </div>
          <button type="button" class="sm-close-x" data-act="close" title="關閉">✕</button>
        </div>

        <div class="sm-grid">
          <section class="sm-section">
            <h3 class="sm-sec-title">操作手感與視覺回饋</h3>

            <div class="sm-slider-row">
              <div class="sm-slider-head">
                <label for="sm-sens">滑鼠靈敏度（Raw Input 零延遲）</label>
                <strong class="sm-sens-val">1.00x</strong>
              </div>
              <input id="sm-sens" type="range" min="0.3" max="2.5" step="0.05" value="1.00" />
            </div>

            <div class="sm-slider-row">
              <div class="sm-slider-head">
                <label for="sm-vol">🔊 戰鬥音效音量（槍聲／技能／腳步）</label>
                <strong class="sm-vol-val">85%</strong>
              </div>
              <input id="sm-vol" type="range" min="0" max="1" step="0.05" value="0.85" />
            </div>

            <div class="sm-slider-row">
              <div class="sm-slider-head">
                <label for="sm-music-vol">🎵 背景音樂音量（動態 BGM）</label>
                <strong class="sm-music-vol-val">52%</strong>
              </div>
              <input id="sm-music-vol" type="range" min="0" max="1" step="0.05" value="0.52" />
            </div>

            <label class="sm-toggle-row">
              <div>
                <strong>受擊與大招畫面震動</strong>
                <span>受傷時依傷害比例震動鏡頭（傷害越大越震）</span>
              </div>
              <input type="checkbox" class="sm-chk-shake" checked />
            </label>

            <label class="sm-toggle-row">
              <div>
                <strong>低血量漸進血紅邊框</strong>
                <span>血量低於 55% 漸紅，低於 25% 啟動心跳脈動警示</span>
              </div>
              <input type="checkbox" class="sm-chk-lowhp" checked />
            </label>

            <label class="sm-toggle-row">
              <div>
                <strong>準星旁短時累計總傷害數字</strong>
                <span>連續命中自動疊加並隨傷害放大變色（類 Apex 回饋）</span>
              </div>
              <input type="checkbox" class="sm-chk-dmgcnt" checked />
            </label>
          </section>

          <section class="sm-section">
            <h3 class="sm-sec-title">自訂按鍵綁定（點擊按鈕後按下新按鍵）</h3>
            <div class="sm-listen-hint hidden">請按下欲綁定的新按鍵（按 ESC 取消）...</div>
            <div class="sm-keybind-list"></div>
          </section>
        </div>

        <div class="sm-footer">
          <button type="button" class="pause-secondary-btn sm-reset-btn" data-act="reset">↺ 恢復預設值</button>
          <button type="button" class="hero-confirm-btn sm-done-btn" data-act="close">✓ 儲存並返回</button>
        </div>
      </div>
    `;

    this.sensInputEl = this.backdropEl.querySelector('#sm-sens')!;
    this.sensValEl = this.backdropEl.querySelector('.sm-sens-val')!;
    this.volInputEl = this.backdropEl.querySelector('#sm-vol')!;
    this.volValEl = this.backdropEl.querySelector('.sm-vol-val')!;
    this.musicVolInputEl = this.backdropEl.querySelector('#sm-music-vol')!;
    this.musicVolValEl = this.backdropEl.querySelector('.sm-music-vol-val')!;
    this.shakeToggleEl = this.backdropEl.querySelector('.sm-chk-shake')!;
    this.lowHpToggleEl = this.backdropEl.querySelector('.sm-chk-lowhp')!;
    this.dmgCounterToggleEl = this.backdropEl.querySelector('.sm-chk-dmgcnt')!;
    this.keybindListEl = this.backdropEl.querySelector('.sm-keybind-list')!;
    this.listenHintEl = this.backdropEl.querySelector('.sm-listen-hint')!;

    this.bindEvents();
    this.syncFromSettings(this.settingsManager.get());
    this.settingsManager.subscribe((next) => this.syncFromSettings(next));

    root.appendChild(this.backdropEl);
  }

  public open(): void {
    this.isOpen = true;
    this.listeningAction = null;
    this.syncFromSettings(this.settingsManager.get());
    this.backdropEl.classList.remove('hidden');
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.listeningAction = null;
    this.listenHintEl.classList.add('hidden');
    this.backdropEl.classList.add('hidden');
    this.onCloseCb?.();
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  private bindEvents(): void {
    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl && !this.listeningAction) {
        this.close();
      }
    });

    this.backdropEl.querySelectorAll('[data-act="close"]').forEach((btn) => {
      btn.addEventListener('click', () => this.close());
    });

    this.backdropEl.querySelector('[data-act="reset"]')?.addEventListener('click', () => {
      this.listeningAction = null;
      this.settingsManager.resetDefaults();
    });

    this.sensInputEl.addEventListener('input', () => {
      const val = Number(this.sensInputEl.value);
      this.settingsManager.update({ mouseSensitivity: val });
    });

    this.volInputEl.addEventListener('input', () => {
      const val = Number(this.volInputEl.value);
      this.settingsManager.update({ masterVolume: val });
    });

    this.musicVolInputEl.addEventListener('input', () => {
      const val = Number(this.musicVolInputEl.value);
      this.settingsManager.update({ musicVolume: val });
    });

    this.shakeToggleEl.addEventListener('change', () => {
      this.settingsManager.update({ screenShakeEnabled: this.shakeToggleEl.checked });
    });

    this.lowHpToggleEl.addEventListener('change', () => {
      this.settingsManager.update({ lowHpVignetteEnabled: this.lowHpToggleEl.checked });
    });

    this.dmgCounterToggleEl.addEventListener('change', () => {
      this.settingsManager.update({ damageCounterEnabled: this.dmgCounterToggleEl.checked });
    });

    this.keybindListEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-bind-action]');
      if (!btn) return;
      const action = btn.dataset.bindAction as KeybindAction;
      this.listeningAction = this.listeningAction === action ? null : action;
      this.renderKeybinds(this.settingsManager.get());
    });

    // 攔截新按鍵綁定（僅於設定視窗開啟且處於監聽狀態時攔截）
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.isOpen) return;
        if (this.listeningAction) {
          e.preventDefault();
          e.stopPropagation();
          if (e.code === 'Escape') {
            this.listeningAction = null;
            this.renderKeybinds(this.settingsManager.get());
            return;
          }
          const targetAction = this.listeningAction;
          this.listeningAction = null;
          this.settingsManager.setKeybind(targetAction, e.code);
          return;
        }
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.close();
        }
      },
      true
    );
  }

  private syncFromSettings(s: GameSettings): void {
    this.sensInputEl.value = s.mouseSensitivity.toFixed(2);
    this.sensValEl.textContent = `${s.mouseSensitivity.toFixed(2)}x`;
    this.volInputEl.value = s.masterVolume.toFixed(2);
    this.volValEl.textContent = `${Math.round(s.masterVolume * 100)}%`;
    this.musicVolInputEl.value = s.musicVolume.toFixed(2);
    this.musicVolValEl.textContent = `${Math.round(s.musicVolume * 100)}%`;
    this.shakeToggleEl.checked = s.screenShakeEnabled;
    this.lowHpToggleEl.checked = s.lowHpVignetteEnabled;
    this.dmgCounterToggleEl.checked = s.damageCounterEnabled;
    this.renderKeybinds(s);
  }

  private renderKeybinds(s: GameSettings): void {
    this.listenHintEl.classList.toggle('hidden', this.listeningAction === null);
    if (this.listeningAction) {
      this.listenHintEl.textContent = `正在設定「${KEYBIND_LABELS[this.listeningAction]}」— 請按下新按鍵（按 ESC 取消）`;
    }

    this.keybindListEl.innerHTML = KEYBIND_ORDER.map((action) => {
      const isListening = this.listeningAction === action;
      const label = KEYBIND_LABELS[action];
      const keyText = isListening ? '等待按鍵...' : formatKeyCodeLabel(s.keybinds[action]);
      return `
        <div class="sm-kb-row ${isListening ? 'is-listening' : ''}">
          <span class="sm-kb-label">${label}</span>
          <button type="button" class="sm-kb-btn ${isListening ? 'is-listening' : ''}" data-bind-action="${action}">
            ${keyText}
          </button>
        </div>
      `;
    }).join('');
  }
}

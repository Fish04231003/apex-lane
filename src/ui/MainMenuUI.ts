import { GameMode } from '../game/types/MatchConfig';

/**
 * 遊戲主介面（Main Menu）
 * 支援：單機自訂雙模式、英雄圖鑑＆3D技能展示、以及階段 5B 即時多人線上開房／輸入房號加入！
 */
export class MainMenuUI {
  private readonly rootEl: HTMLDivElement;
  private readonly statusEl: HTMLDivElement;
  private readonly nameInputEl: HTMLInputElement;
  private readonly codeInputEl: HTMLInputElement;
  private visible = true;

  constructor(
    container: HTMLElement,
    callbacks: {
      onOpenLobby: (presetMode: GameMode) => void;
      onOpenGallery: () => void;
      onOpenSettings: () => void;
      onOpenRoomBrowser: (playerName: string) => void;
      onCreateOnlineRoom: (playerName: string) => void;
      onJoinOnlineRoom: (roomCode: string, playerName: string) => void;
    }
  ) {
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'main-menu-backdrop';
    this.rootEl.innerHTML = `
      <div class="main-menu-card main-menu-clean">
        <div class="mm-top-bar">
          <div class="mm-brand">
            <div class="p1-badge">FIRST-PERSON 3D MOBA</div>
            <h1 class="mm-title">APEX LANE</h1>
            <p class="mm-subtitle">10 位英雄 · 四大對戰模式 · 好友即時連線</p>
          </div>
          <div class="mm-top-tools">
            <button type="button" class="mm-tool-btn mm-tool-gallery" data-action="gallery">🎨 英雄圖鑑 (10)</button>
            <button type="button" class="mm-tool-btn mm-tool-settings" data-action="settings">⚙ 遊戲設定</button>
          </div>
        </div>

        <div class="mm-section-label">單機 / 自訂對戰模式</div>
        <div class="mm-modes-grid">
          <button type="button" class="mm-btn mm-btn-primary mm-mode-card" data-action="push">
            <span class="mm-btn-title">🏰 經典三路推塔</span>
            <span class="mm-btn-desc">220×220 峽谷 · 進階兵線 · 塔盾迷霧</span>
          </button>

          <button type="button" class="mm-btn mm-btn-tdm mm-mode-card" data-action="tdm">
            <span class="mm-btn-title">⚔ 團隊戰鬥</span>
            <span class="mm-btn-desc">96×76 快節奏對槍 · 4s 快速復活</span>
          </button>

          <button type="button" class="mm-btn mm-btn-elim mm-mode-card" data-action="elim">
            <span class="mm-btn-title">☠ 殲滅模式</span>
            <span class="mm-btn-desc">136×104 戰術大圖 · 單命搶勝制</span>
          </button>

          <button type="button" class="mm-btn mm-btn-payload mm-mode-card" data-action="payload">
            <span class="mm-btn-title">🚛 護送推進</span>
            <span class="mm-btn-desc">上下坡多彎道 · 兩回合攻守互換</span>
          </button>
        </div>

        <div class="mm-online-panel mm-online-compact">
          <div class="mm-online-title">🌐 好友多人連線（2~10 人＋AI 自動補位）</div>
          <div class="mm-online-inputs">
            <input type="text" class="mm-input mm-name-input" placeholder="你的暱稱" maxlength="12" value="玩家" />
            <input type="text" class="mm-input mm-code-input" placeholder="輸入 4 碼房號" maxlength="6" />
          </div>
          <div class="mm-online-row mm-online-row-3">
            <button type="button" class="mm-btn-online mm-browser-btn" data-action="room-browser">🌐 房間大廳列表</button>
            <button type="button" class="mm-btn-online mm-create-btn" data-action="create-room">＋ 建立線上房間</button>
            <button type="button" class="mm-btn-online mm-join-btn" data-action="join-room">➜ 房號加入</button>
          </div>
          <div class="mm-online-status"></div>
        </div>
      </div>
    `;

    this.statusEl = this.rootEl.querySelector('.mm-online-status')!;
    this.nameInputEl = this.rootEl.querySelector('.mm-name-input')!;
    this.codeInputEl = this.rootEl.querySelector('.mm-code-input')!;

    this.rootEl.querySelector('[data-action="push"]')!.addEventListener('click', () => {
      this.hide();
      callbacks.onOpenLobby('push_3lane');
    });
    this.rootEl.querySelector('[data-action="tdm"]')!.addEventListener('click', () => {
      this.hide();
      callbacks.onOpenLobby('team_deathmatch');
    });
    this.rootEl.querySelector('[data-action="elim"]')!.addEventListener('click', () => {
      this.hide();
      callbacks.onOpenLobby('elimination');
    });
    this.rootEl.querySelector('[data-action="payload"]')!.addEventListener('click', () => {
      this.hide();
      callbacks.onOpenLobby('payload_escort');
    });
    this.rootEl.querySelector('[data-action="gallery"]')!.addEventListener('click', () => {
      this.hide();
      callbacks.onOpenGallery();
    });
    this.rootEl.querySelector('[data-action="settings"]')!.addEventListener('click', () => {
      callbacks.onOpenSettings();
    });
    this.rootEl.querySelector('[data-action="room-browser"]')!.addEventListener('click', () => {
      callbacks.onOpenRoomBrowser(this.nameInputEl.value.trim() || '玩家');
    });
    this.rootEl.querySelector('[data-action="create-room"]')!.addEventListener('click', () => {
      this.setStatus('正在連線建立多人房間...', false);
      callbacks.onCreateOnlineRoom(this.nameInputEl.value.trim() || '房主');
    });
    this.rootEl.querySelector('[data-action="join-room"]')!.addEventListener('click', () => {
      const code = this.codeInputEl.value.trim().toUpperCase();
      if (!code) {
        this.setStatus('請先在上方輸入 4 碼房號！', true);
        this.codeInputEl.focus();
        return;
      }
      this.setStatus(`正在加入房間 ${code}...`, false);
      callbacks.onJoinOnlineRoom(code, this.nameInputEl.value.trim() || '好友');
    });

    container.appendChild(this.rootEl);
  }

  public setStatus(msg: string, isError = false): void {
    this.statusEl.textContent = msg;
    this.statusEl.classList.toggle('is-error', isError);
  }

  public setPlayerName(name: string): void {
    if (name) {
      this.nameInputEl.value = name.slice(0, 12);
    }
  }

  public show(notice?: string, isError = false): void {
    this.visible = true;
    this.rootEl.classList.remove('hidden');
    if (notice !== undefined) {
      this.setStatus(notice, isError);
    }
  }

  public hide(): void {
    this.visible = false;
    this.rootEl.classList.add('hidden');
  }

  public isVisible(): boolean {
    return this.visible;
  }
}

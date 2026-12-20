import { GameMode } from '../game/types/MatchConfig';
import { PublicRoomInfo } from '../net/MultiplayerClient';
import { escapeHtml } from '../utils/html';

type ModeFilter = GameMode | 'all';

const MODE_LABELS: Record<GameMode, { icon: string; name: string; cls: string }> = {
  push_3lane: { icon: '🏰', name: '經典三路推塔', cls: 'rb-mode-push' },
  team_deathmatch: { icon: '⚔', name: '團隊戰鬥', cls: 'rb-mode-tdm' },
  elimination: { icon: '☠', name: '殲滅模式', cls: 'rb-mode-elim' },
  payload_escort: { icon: '🚛', name: '護送推進', cls: 'rb-mode-payload' },
};

const FILTER_TABS: Array<{ key: ModeFilter; label: string }> = [
  { key: 'all', label: '全部房間' },
  { key: 'push_3lane', label: '🏰 三路推塔' },
  { key: 'team_deathmatch', label: '⚔ 團隊戰鬥' },
  { key: 'elimination', label: '☠ 殲滅模式' },
  { key: 'payload_escort', label: '🚛 護送推進' },
];

export interface RoomBrowserCallbacks {
  onRequestRefresh: () => void;
  onJoinRoom: (roomCode: string, playerName: string) => void;
  onCreatePublicRoom: (playerName: string, mode: GameMode, roomName: string) => void;
  onNicknameChange?: (playerName: string) => void;
}

/**
 * 公開房間大廳瀏覽器（Room Browser Modal）
 * - 即時列出所有公開房間（模式、房名、房主、人數、狀態）
 * - 支援模式篩選、4 秒自動刷新、一鍵加入、快速建立公開房
 */
export class RoomBrowserUI {
  private readonly rootEl: HTMLDivElement;
  private readonly listEl: HTMLDivElement;
  private readonly statusEl: HTMLDivElement;
  private readonly countEl: HTMLSpanElement;
  private readonly nameInputEl: HTMLInputElement;
  private readonly roomNameInputEl: HTMLInputElement;
  private readonly modeSelectEl: HTMLSelectElement;
  private readonly filterBarEl: HTMLDivElement;
  private readonly callbacks: RoomBrowserCallbacks;

  private rooms: PublicRoomInfo[] = [];
  private activeFilter: ModeFilter = 'all';
  private open = false;
  private loading = false;
  private refreshTimer: number | null = null;

  constructor(container: HTMLElement, callbacks: RoomBrowserCallbacks) {
    this.callbacks = callbacks;
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'room-browser-backdrop hidden';
    this.rootEl.innerHTML = `
      <div class="room-browser-modal" role="dialog" aria-label="公開房間大廳">
        <div class="rb-header">
          <div class="rb-title-group">
            <div class="p1-badge">PUBLIC SERVER BROWSER</div>
            <div class="rb-title-row">
              <h2>🌐 公開房間大廳</h2>
              <span class="rb-count-pill">0 間公開房</span>
            </div>
          </div>
          <div class="rb-header-actions">
            <button type="button" class="rb-btn rb-refresh-btn" data-action="refresh">🔄 刷新列表</button>
            <button type="button" class="rb-btn rb-close-btn" data-action="close">✕ 關閉</button>
          </div>
        </div>

        <div class="rb-quick-create">
          <div class="rb-qc-field rb-qc-nick">
            <label>你的暱稱</label>
            <input type="text" class="rb-input rb-nick-input" placeholder="輸入暱稱" maxlength="12" value="玩家" />
          </div>
          <div class="rb-qc-field rb-qc-roomname">
            <label>快速開房名稱（選填）</label>
            <input type="text" class="rb-input rb-roomname-input" placeholder="例如：輕鬆同樂、歡迎新手！" maxlength="20" />
          </div>
          <div class="rb-qc-field rb-qc-mode">
            <label>模式</label>
            <select class="rb-input rb-mode-select">
              <option value="push_3lane">🏰 經典三路推塔</option>
              <option value="team_deathmatch">⚔ 團隊戰鬥</option>
              <option value="elimination">☠ 殲滅模式</option>
              <option value="payload_escort">🚛 護送推進</option>
            </select>
          </div>
          <button type="button" class="rb-btn rb-create-btn" data-action="create-public">＋ 建立公開房</button>
        </div>

        <div class="rb-toolbar">
          <div class="rb-filter-tabs"></div>
          <div class="rb-status"></div>
        </div>

        <div class="rb-list-wrap"></div>
      </div>
    `;

    this.listEl = this.rootEl.querySelector('.rb-list-wrap')!;
    this.statusEl = this.rootEl.querySelector('.rb-status')!;
    this.countEl = this.rootEl.querySelector('.rb-count-pill')!;
    this.nameInputEl = this.rootEl.querySelector('.rb-nick-input')!;
    this.roomNameInputEl = this.rootEl.querySelector('.rb-roomname-input')!;
    this.modeSelectEl = this.rootEl.querySelector('.rb-mode-select')!;
    this.filterBarEl = this.rootEl.querySelector('.rb-filter-tabs')!;

    this.rootEl.addEventListener('click', (e) => {
      if (e.target === this.rootEl) this.close();
    });

    this.rootEl.querySelector('[data-action="close"]')!.addEventListener('click', () => {
      this.close();
    });

    this.rootEl.querySelector('[data-action="refresh"]')!.addEventListener('click', () => {
      this.triggerRefresh();
    });

    this.rootEl.querySelector('[data-action="create-public"]')!.addEventListener('click', () => {
      const nick = this.nameInputEl.value.trim() || '房主';
      const roomName = this.roomNameInputEl.value.trim();
      const mode = this.modeSelectEl.value as GameMode;
      this.setStatus('正在建立公開房間...', false);
      this.callbacks.onCreatePublicRoom(nick, mode, roomName);
    });

    this.nameInputEl.addEventListener('input', () => {
      this.callbacks.onNicknameChange?.(this.nameInputEl.value.trim());
    });

    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') {
        e.preventDefault();
        this.close();
      }
    });

    container.appendChild(this.rootEl);
    this.renderFilterTabs();
    this.renderRooms();
  }

  public isOpen(): boolean {
    return this.open;
  }

  public openModal(initialNickname?: string): void {
    if (initialNickname) {
      this.nameInputEl.value = initialNickname;
    }
    this.open = true;
    this.rootEl.classList.remove('hidden');
    this.triggerRefresh();
    this.stopAutoRefresh();
    this.refreshTimer = window.setInterval(() => {
      if (this.open) {
        this.callbacks.onRequestRefresh();
      }
    }, 4000);
  }

  public close(): void {
    this.open = false;
    this.rootEl.classList.add('hidden');
    this.stopAutoRefresh();
  }

  private stopAutoRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private triggerRefresh(): void {
    this.loading = true;
    this.setStatus('正在同步公開房間清單...', false);
    this.callbacks.onRequestRefresh();
  }

  public setRooms(rooms: PublicRoomInfo[]): void {
    this.loading = false;
    this.rooms = rooms;
    this.countEl.textContent = `${rooms.length} 間公開房`;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    this.setStatus(`已更新 (${hh}:${mm}:${ss}) · 每 4 秒自動同步`, false);
    this.renderFilterTabs();
    this.renderRooms();
  }

  public setStatus(msg: string, isError = false): void {
    this.statusEl.textContent = msg;
    this.statusEl.classList.toggle('is-error', isError);
  }

  private renderFilterTabs(): void {
    this.filterBarEl.innerHTML = FILTER_TABS.map((t) => {
      const count =
        t.key === 'all'
          ? this.rooms.length
          : this.rooms.filter((r) => r.mode === t.key).length;
      return `
        <button type="button" class="rb-filter-tab ${this.activeFilter === t.key ? 'active' : ''}" data-rb-filter="${t.key}">
          ${t.label} <span class="rb-ft-cnt">${count}</span>
        </button>
      `;
    }).join('');

    this.filterBarEl.querySelectorAll('[data-rb-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeFilter = btn.getAttribute('data-rb-filter') as ModeFilter;
        this.renderFilterTabs();
        this.renderRooms();
      });
    });
  }

  private renderRooms(): void {
    const filtered =
      this.activeFilter === 'all'
        ? this.rooms
        : this.rooms.filter((r) => r.mode === this.activeFilter);

    if (this.loading && this.rooms.length === 0) {
      this.listEl.innerHTML = `
        <div class="rb-empty">
          <div class="rb-empty-icon">📡</div>
          <div class="rb-empty-title">正在連線取得房間列表...</div>
          <div class="rb-empty-sub">請稍候片刻</div>
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      this.listEl.innerHTML = `
        <div class="rb-empty">
          <div class="rb-empty-icon">🏟</div>
          <div class="rb-empty-title">目前沒有符合條件的公開房間</div>
          <div class="rb-empty-sub">你可以直接點上方「＋ 建立公開房」成為第一位房主，朋友打開房間大廳就能看到並一鍵加入！</div>
        </div>
      `;
      return;
    }

    this.listEl.innerHTML = filtered
      .map((room) => {
        const meta = MODE_LABELS[room.mode] ?? MODE_LABELS.push_3lane;
        const isPlaying = room.phase !== 'lobby';
        const isFull = room.humanCount >= room.maxPlayers;
        const canJoin = !isPlaying && !isFull;
        const statusText = isPlaying ? '⚔ 對戰中' : isFull ? '已滿員' : '🟢 等待加入';
        const statusCls = isPlaying ? 'is-playing' : isFull ? 'is-full' : 'is-open';

        return `
          <div class="rb-room-card ${isPlaying ? 'is-dim' : ''}">
            <div class="rb-room-left">
              <div class="rb-room-top">
                <span class="rb-mode-badge ${meta.cls}">${meta.icon} ${meta.name}</span>
                <span class="rb-code-pill">#${escapeHtml(room.code)}</span>
                <span class="rb-phase-pill ${statusCls}">${statusText}</span>
              </div>
              <div class="rb-room-name">${escapeHtml(room.name)}</div>
              <div class="rb-room-meta">
                <span>👑 房主：<b>${escapeHtml(room.hostName)}</b></span>
                <span>👥 真人玩家：<b>${room.humanCount} / ${room.maxPlayers}</b>（其餘自動補 AI）</span>
              </div>
            </div>
            <div class="rb-room-right">
              <button
                type="button"
                class="rb-join-btn"
                data-join-code="${escapeHtml(room.code)}"
                ${canJoin ? '' : 'disabled'}
              >
                ${canJoin ? '➜ 加入房間' : isPlaying ? '對戰進行中' : '人數已滿'}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    this.listEl.querySelectorAll('[data-join-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.getAttribute('data-join-code') || '';
        const nick = this.nameInputEl.value.trim() || '玩家';
        if (!code) return;
        this.setStatus(`正在加入房間 #${code}...`, false);
        this.callbacks.onJoinRoom(code, nick);
      });
    });
  }
}

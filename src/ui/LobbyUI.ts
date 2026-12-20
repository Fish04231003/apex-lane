import { getHeroPortrait } from '../engine/HeroPortraitGenerator';
import { escapeHtml } from '../utils/html';
import {
  HERO_CONFIGS,
  HERO_ORDER,
  HeroId,
  HeroRoleGroup,
} from '../game/types/HeroTypes';
import {
  createDefaultMatchConfig,
  GameMode,
  LobbySlot,
  MatchConfig,
} from '../game/types/MatchConfig';
import { Team } from '../game/types/Team';
import { OnlineRoomState } from '../net/MultiplayerClient';

export interface OnlineLobbyHandlers {
  onSendAction: (action: string, extra?: Record<string, unknown>) => void;
  onStartOnlineMatch: () => void;
  onLeaveOnlineRoom: () => void;
}

type RoleFilter = HeroRoleGroup | 'all';

const ROLE_TABS: Array<{ key: RoleFilter; icon: string; label: string }> = [
  { key: 'tank', icon: '🛡', label: '坦克' },
  { key: 'marksman', icon: '🏹', label: '射手' },
  { key: 'mage', icon: '✨', label: '法師' },
  { key: 'assassin', icon: '🗡', label: '刺客' },
  { key: 'support', icon: '💚', label: '輔助' },
  { key: 'all', icon: '★', label: '全部' },
];

/**
 * 自訂對戰大廳（單機自訂＋多人好友房間）
 * - 分層定位選角（坦克／射手／法師／刺客／輔助／全部）＋ 3D 實機人物展示圖
 * - 彈出式 AI 定位分類選角視窗（點擊「選英雄 ▾」一鍵精準指定任意 AI 英雄！）
 */
export class LobbyUI {
  private readonly rootEl: HTMLDivElement;
  private config: MatchConfig = createDefaultMatchConfig('push_3lane');
  private visible = false;

  // 多人房間狀態（null 代表單機模式）
  private onlineRoom: OnlineRoomState | null = null;
  private onlineSelfId: string | null = null;
  private copyTip = '';
  private editingRoomName = false;

  // 玩家選角區目前定位分頁
  private playerRoleTab: RoleFilter = 'marksman';

  // AI 選擇器彈窗狀態（null 代表未開啟）
  private aiModalTarget: { team: Team; slotIndex: number } | null = null;
  private aiModalRoleTab: RoleFilter = 'tank';

  private readonly onBack: () => void;
  private readonly onStartMatch: (cfg: MatchConfig) => void;
  private readonly onlineHandlers: OnlineLobbyHandlers;

  constructor(
    container: HTMLElement,
    onBack: () => void,
    onStartMatch: (cfg: MatchConfig) => void,
    onlineHandlers: OnlineLobbyHandlers
  ) {
    this.onBack = onBack;
    this.onStartMatch = onStartMatch;
    this.onlineHandlers = onlineHandlers;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'lobby-backdrop hidden';
    container.appendChild(this.rootEl);
  }

  public show(presetMode?: GameMode, presetHero?: HeroId): void {
    this.onlineRoom = null;
    this.onlineSelfId = null;
    this.aiModalTarget = null;
    if (presetMode) {
      this.config.mode = presetMode;
    }
    if (presetHero) {
      this.config.playerHero = presetHero;
      const playerSlot = this.config.slots.find((s) => s.kind === 'player');
      if (playerSlot) playerSlot.heroId = presetHero;
    }
    this.playerRoleTab = HERO_CONFIGS[this.config.playerHero].roleGroup;
    this.visible = true;
    this.rootEl.classList.remove('hidden');
    this.render();
  }

  public showOnline(room: OnlineRoomState, selfId: string): void {
    this.onlineRoom = room;
    this.onlineSelfId = selfId;
    this.copyTip = '';
    this.editingRoomName = false;
    this.aiModalTarget = null;
    const mySlot = room.slots.find((s) => s.playerId === selfId);
    if (mySlot) {
      this.playerRoleTab = HERO_CONFIGS[mySlot.heroId].roleGroup;
    }
    this.visible = true;
    this.rootEl.classList.remove('hidden');
    this.render();
  }

  public updateOnlineRoom(room: OnlineRoomState): void {
    if (!this.onlineRoom) return;
    this.onlineRoom = room;
    if (this.visible) this.render();
  }

  public hide(): void {
    this.visible = false;
    this.aiModalTarget = null;
    this.rootEl.classList.add('hidden');
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getConfig(): MatchConfig {
    return {
      ...this.config,
      slots: this.config.slots.map((s) => ({ ...s })),
    };
  }

  private applySizePreset(perTeam: 1 | 3 | 5): void {
    this.aiModalTarget = null;
    if (this.onlineRoom) {
      this.onlineHandlers.onSendAction('set_preset', { perTeam });
      return;
    }
    const myTeam = this.config.playerTeam;
    const myHero = this.config.playerHero;
    const otherHeroes = HERO_ORDER.filter((h) => h !== myHero);

    const buildTeam = (team: Team): LobbySlot[] => {
      const list: LobbySlot[] = [];
      let aiCursor = 0;
      for (let i = 0; i < 5; i++) {
        if (i === 0 && team === myTeam) {
          list.push({ slotIndex: i, team, kind: 'player', heroId: myHero });
        } else if (i < perTeam) {
          const heroId =
            team === myTeam
              ? otherHeroes[aiCursor++ % otherHeroes.length]
              : HERO_ORDER[(5 + i) % HERO_ORDER.length];
          list.push({ slotIndex: i, team, kind: 'ai', heroId });
        } else {
          list.push({ slotIndex: i, team, kind: 'empty', heroId: HERO_ORDER[i % HERO_ORDER.length] });
        }
      }
      return list;
    };

    this.config.slots = [...buildTeam('blue'), ...buildTeam('red')];
    this.render();
  }

  private switchPlayerTeam(targetTeam: Team): void {
    this.aiModalTarget = null;
    if (this.onlineRoom) {
      this.onlineHandlers.onSendAction('switch_team', { team: targetTeam });
      return;
    }
    if (this.config.playerTeam === targetTeam) return;
    const oldPlayerSlot = this.config.slots.find((s) => s.kind === 'player');
    const targetSlots = this.config.slots.filter((s) => s.team === targetTeam);
    const swapTarget = targetSlots.find((s) => s.kind === 'ai') ?? targetSlots[0];

    if (oldPlayerSlot && swapTarget) {
      oldPlayerSlot.kind = 'ai';
      swapTarget.kind = 'player';
      swapTarget.heroId = this.config.playerHero;
      this.config.playerTeam = targetTeam;
    }
    this.render();
  }

  private setPlayerHero(heroId: HeroId): void {
    if (this.onlineRoom) {
      this.onlineHandlers.onSendAction('pick_hero', { heroId });
      return;
    }
    this.config.playerHero = heroId;
    const playerSlot = this.config.slots.find((s) => s.kind === 'player');
    if (playerSlot) playerSlot.heroId = heroId;
    this.render();
  }

  private toggleSlotKind(team: Team, slotIndex: number): void {
    if (this.aiModalTarget?.team === team && this.aiModalTarget.slotIndex === slotIndex) {
      this.aiModalTarget = null;
    }
    if (this.onlineRoom) {
      this.onlineHandlers.onSendAction('toggle_slot', { team, slotIndex });
      return;
    }
    const slot = this.config.slots.find((s) => s.team === team && s.slotIndex === slotIndex);
    if (!slot || slot.kind === 'player') return;
    slot.kind = slot.kind === 'ai' ? 'empty' : 'ai';
    this.render();
  }

  private setSlotHero(team: Team, slotIndex: number, heroId: HeroId): void {
    this.aiModalTarget = null;
    if (this.onlineRoom) {
      this.onlineHandlers.onSendAction('set_slot_hero', { team, slotIndex, heroId });
      return;
    }
    const slot = this.config.slots.find((s) => s.team === team && s.slotIndex === slotIndex);
    if (!slot || slot.kind !== 'ai') return;
    slot.heroId = heroId;
    this.render();
  }

  private renderPortraitImg(heroId: HeroId, cls: string): string {
    const src = getHeroPortrait(heroId);
    const cfg = HERO_CONFIGS[heroId];
    if (src) {
      return `<img class="${cls}" src="${src}" alt="${cfg.name}" draggable="false" />`;
    }
    return `<div class="${cls} portrait-fallback" style="color:${cfg.accentColor}">${cfg.name.slice(0, 1)}</div>`;
  }

  private renderRoleTabsHtml(activeTab: RoleFilter, attrName: string): string {
    return ROLE_TABS.map((t) => {
      const count =
        t.key === 'all'
          ? HERO_ORDER.length
          : HERO_ORDER.filter((id) => HERO_CONFIGS[id].roleGroup === t.key).length;
      const isAct = activeTab === t.key ? 'active' : '';
      return `
        <button type="button" class="role-filter-tab ${isAct}" ${attrName}="${t.key}">
          <span class="rft-icon">${t.icon}</span>
          <span>${t.label}</span>
          <span class="rft-count">${count}</span>
        </button>
      `;
    }).join('');
  }

  private renderPortraitCardsHtml(
    filter: RoleFilter,
    selectedId: HeroId | null,
    attrName: string,
    compact = false
  ): string {
    const heroes =
      filter === 'all'
        ? HERO_ORDER
        : HERO_ORDER.filter((id) => HERO_CONFIGS[id].roleGroup === filter);
    return heroes
      .map((id) => {
        const cfg = HERO_CONFIGS[id];
        const sel = id === selectedId ? 'selected' : '';
        return `
          <button
            type="button"
            class="hero-portrait-card ${sel} ${compact ? 'is-compact' : ''}"
            style="--hero-accent:${cfg.accentColor}"
            ${attrName}="${id}"
          >
            <div class="hpc-thumb">
              ${this.renderPortraitImg(id, 'hpc-img')}
              <span class="hpc-hp">HP ${cfg.maxHp}</span>
            </div>
            <div class="hpc-meta">
              <div class="hpc-name-row">
                <strong>${cfg.name}</strong>
                <span class="hpc-role-badge">${cfg.role.split(' ')[0]}</span>
              </div>
              <div class="hpc-tag">${cfg.roleTag}</div>
            </div>
          </button>
        `;
      })
      .join('');
  }

  private render(): void {
    const isOnline = this.onlineRoom !== null;
    const isHost = !isOnline || this.onlineRoom!.hostId === this.onlineSelfId;
    const mode: GameMode = isOnline ? this.onlineRoom!.mode : this.config.mode;
    const tdmKillGoal = isOnline ? this.onlineRoom!.tdmKillGoal : this.config.tdmKillGoal;
    const tdmTimeLimitSec = isOnline
      ? this.onlineRoom!.tdmTimeLimitSec
      : this.config.tdmTimeLimitSec;
    const elimRoundGoal = isOnline
      ? this.onlineRoom!.elimRoundGoal ?? 3
      : this.config.elimRoundGoal ?? 3;
    const slots: LobbySlot[] = isOnline ? this.onlineRoom!.slots : this.config.slots;

    const mySlot = isOnline
      ? slots.find((s) => s.playerId === this.onlineSelfId)
      : slots.find((s) => s.kind === 'player');
    const myTeam: Team = mySlot?.team ?? this.config.playerTeam;
    const myHero: HeroId = mySlot?.heroId ?? this.config.playerHero;

    const isTDM = mode === 'team_deathmatch';
    const isElim = mode === 'elimination';
    const isPayload = mode === 'payload_escort';
    const playerHeroCfg = HERO_CONFIGS[myHero];

    const renderTeamColumn = (team: Team) => {
      const isBlue = team === 'blue';
      const teamSlots = slots.filter((s) => s.team === team);
      const isMyTeam = myTeam === team;

      const rows = teamSlots
        .map((s) => {
          const cfg = HERO_CONFIGS[s.heroId];
          if (s.kind === 'player') {
            const isMe = !isOnline || s.playerId === this.onlineSelfId;
            const isSlotHost = isOnline && s.playerId === this.onlineRoom!.hostId;
            const tagText = isMe ? '你' : isSlotHost ? '房主' : '真人';
            const displayName = s.playerName
              ? `${escapeHtml(s.playerName)} · ${cfg.name}`
              : cfg.name;
            return `
              <div class="lobby-slot ${isMe ? 'is-player' : 'is-human-peer'}">
                <div class="slot-left">
                  <div class="slot-avatar" style="--hero-accent:${cfg.accentColor}">
                    ${this.renderPortraitImg(s.heroId, 'slot-avatar-img')}
                  </div>
                  <span class="slot-tag ${isMe ? 'tag-player' : 'tag-peer'}">${tagText}</span>
                  <strong>${displayName}</strong>
                  <span class="slot-role">${cfg.role.split(' ')[0]}</span>
                </div>
                <span class="slot-locked-note">${isMe ? '於下方選角' : '已就緒'}</span>
              </div>
            `;
          }
          if (s.kind === 'empty') {
            return `
              <div class="lobby-slot is-empty">
                <span class="slot-empty-label">空位（已關閉）</span>
                ${
                  isHost
                    ? `<button type="button" class="slot-mini-btn" data-toggle="${team}:${s.slotIndex}">+ 加入 AI</button>`
                    : '<span class="slot-empty-label">僅房主可調整</span>'
                }
              </div>
            `;
          }
          return `
            <div class="lobby-slot is-ai">
              <div class="slot-left">
                <div class="slot-avatar" style="--hero-accent:${cfg.accentColor}">
                  ${this.renderPortraitImg(s.heroId, 'slot-avatar-img')}
                </div>
                <span class="slot-tag tag-ai">AI</span>
                <strong>${cfg.name}</strong>
                <span class="slot-role">${cfg.role.split(' ')[0]}</span>
              </div>
              ${
                isHost
                  ? `<div class="slot-btns">
                      <button type="button" class="slot-mini-btn slot-pick-ai-btn" data-open-ai-picker="${team}:${s.slotIndex}">選英雄 ▾</button>
                      <button type="button" class="slot-mini-btn btn-danger" data-toggle="${team}:${s.slotIndex}">關閉</button>
                    </div>`
                  : '<span class="slot-role">AI 補位</span>'
              }
            </div>
          `;
        })
        .join('');

      return `
        <div class="lobby-team-col ${isBlue ? 'col-blue' : 'col-red'}">
          <div class="lobby-team-head">
            <span>${isBlue ? '藍隊 (BLUE TEAM)' : '紅隊 (RED TEAM)'}</span>
            ${
              isMyTeam
                ? '<span class="my-team-pill">你目前在此隊</span>'
                : `<button type="button" class="switch-team-btn" data-join-team="${team}">切換至此隊</button>`
            }
          </div>
          <div class="lobby-slots-list">${rows}</div>
        </div>
      `;
    };

    // AI 彈出式定位分類選角視窗
    let aiModalHtml = '';
    if (this.aiModalTarget && isHost) {
      const targetSlot = slots.find(
        (s) => s.team === this.aiModalTarget!.team && s.slotIndex === this.aiModalTarget!.slotIndex
      );
      if (targetSlot && targetSlot.kind === 'ai') {
        const teamName = targetSlot.team === 'blue' ? '藍隊' : '紅隊';
        aiModalHtml = `
          <div class="ai-picker-overlay" data-action="close-ai-modal">
            <div class="ai-picker-modal">
              <div class="apm-head">
                <div>
                  <div class="p1-badge">AI HERO SELECTOR</div>
                  <h3>指定 AI 英雄 — ${teamName} #${targetSlot.slotIndex + 1}（目前：${HERO_CONFIGS[targetSlot.heroId].name}）</h3>
                </div>
                <button type="button" class="apm-close-btn" data-action="close-ai-modal-btn">✕ 關閉</button>
              </div>
              <div class="role-filter-bar">
                ${this.renderRoleTabsHtml(this.aiModalRoleTab, 'data-ai-role-tab')}
              </div>
              <div class="hero-portrait-grid is-modal">
                ${this.renderPortraitCardsHtml(this.aiModalRoleTab, targetSlot.heroId, 'data-assign-ai-hero', true)}
              </div>
            </div>
          </div>
        `;
      }
    }

    const humanCount = slots.filter((s) => s.kind === 'player').length;
    const onlineRoomName = isOnline ? escapeHtml(this.onlineRoom!.name || '多人好友連線大廳') : '';
    const isPublicRoom = isOnline ? this.onlineRoom!.isPublic !== false : false;

    this.rootEl.innerHTML = `
      <div class="lobby-panel">
        <div class="lobby-top-bar">
          <div class="lobby-title-wrap">
            <div class="p1-badge">${isOnline ? `ONLINE ROOM · 真人玩家 ${humanCount} 位` : 'CUSTOM ROOM LOBBY'}</div>
            <div class="lobby-head-line">
              ${
                isOnline && this.editingRoomName && isHost
                  ? `<div class="room-rename-form">
                      <input type="text" class="room-rename-input" maxlength="20" value="${onlineRoomName}" />
                      <button type="button" class="chip-btn active" data-action="save-room-name">儲存</button>
                      <button type="button" class="chip-btn" data-action="cancel-room-name">取消</button>
                    </div>`
                  : `<h2>${isOnline ? onlineRoomName : '自訂對戰大廳'}</h2>`
              }
              ${
                isOnline && isHost && !this.editingRoomName
                  ? `<button type="button" class="chip-btn lobby-rename-btn" data-action="edit-room-name" title="修改房間名稱">✏ 改名</button>`
                  : ''
              }
              ${
                isOnline
                  ? `<div class="room-code-box">
                      <span>房號</span>
                      <strong class="room-code-val">${this.onlineRoom!.code}</strong>
                      <button type="button" class="chip-btn" data-action="copy-code">${this.copyTip || '複製房號'}</button>
                    </div>
                    ${
                      isHost
                        ? `<button type="button" class="lobby-vis-btn ${isPublicRoom ? 'is-public' : 'is-private'}" data-action="toggle-public" title="切換是否顯示於公開房間大廳">
                            ${isPublicRoom ? '🌐 公開房（大廳可見）' : '🔒 私密房（僅房號）'}
                          </button>`
                        : `<span class="lobby-vis-badge ${isPublicRoom ? 'is-public' : 'is-private'}">
                            ${isPublicRoom ? '🌐 公開房間' : '🔒 私密房間'}
                          </span>`
                    }`
                  : ''
              }
            </div>
          </div>
          <div class="lobby-mode-tabs">
            <button type="button" class="mode-tab ${mode === 'push_3lane' ? 'active' : ''}" data-mode="push_3lane" ${!isHost ? 'disabled' : ''}>經典三路推塔</button>
            <button type="button" class="mode-tab ${isTDM ? 'active' : ''}" data-mode="team_deathmatch" ${!isHost ? 'disabled' : ''}>團隊戰鬥 (96×76)</button>
            <button type="button" class="mode-tab ${isElim ? 'active' : ''}" data-mode="elimination" ${!isHost ? 'disabled' : ''}>殲滅模式 (單命)</button>
            <button type="button" class="mode-tab ${isPayload ? 'active' : ''}" data-mode="payload_escort" ${!isHost ? 'disabled' : ''}>護送推進 (上下坡)</button>
          </div>
        </div>

        <div class="lobby-controls-strip">
          <div class="ctrl-group">
            <span class="ctrl-label">快速人數：</span>
            <button type="button" class="chip-btn" data-preset="5" ${!isHost ? 'disabled' : ''}>5v5 滿編</button>
            <button type="button" class="chip-btn" data-preset="3" ${!isHost ? 'disabled' : ''}>3v3 輕量</button>
            <button type="button" class="chip-btn" data-preset="1" ${!isHost ? 'disabled' : ''}>1v1 單挑</button>
          </div>
          ${
            isTDM
              ? `
            <div class="ctrl-group">
              <span class="ctrl-label">獲勝擊殺：</span>
              ${[15, 25, 40]
                .map(
                  (g) =>
                    `<button type="button" class="chip-btn ${tdmKillGoal === g ? 'active' : ''}" data-goal="${g}" ${!isHost ? 'disabled' : ''}>${g} 擊殺</button>`
                )
                .join('')}
              <span class="ctrl-label" style="margin-left:10px">時限：</span>
              ${[180, 300, 480]
                .map(
                  (sec) =>
                    `<button type="button" class="chip-btn ${tdmTimeLimitSec === sec ? 'active' : ''}" data-time="${sec}" ${!isHost ? 'disabled' : ''}>${sec / 60} 分鐘</button>`
                )
                .join('')}
            </div>
          `
              : isElim
                ? `
            <div class="ctrl-group">
              <span class="ctrl-label">殲滅搶勝制：</span>
              ${[1, 3, 5]
                .map(
                  (r) =>
                    `<button type="button" class="chip-btn ${elimRoundGoal === r ? 'active' : ''}" data-elim-goal="${r}" ${!isHost ? 'disabled' : ''}>搶 ${r} 勝${r === 1 ? ' (單局決勝)' : ''}</button>`
                )
                .join('')}
              <span class="ctrl-note" style="margin-left:8px">每回合單命不復活，敵方全員陣亡即贏下該回合！</span>
            </div>
          `
                : isPayload
                  ? `<div class="ctrl-note">🚚 兩回合互換攻守：第 1 回合藍隊護送運載車爬坡過彎、紅隊防守 → 中場互換攻守比誰推得更遠／更快！</div>`
                  : `<div class="ctrl-note">${isOnline ? '將房號分享給朋友即可加入同隊並肩或換隊對打！' : '點選下方定位分頁挑選你的英雄，或點 AI 旁的「選英雄 ▾」快速指定陣容！'}</div>`
          }
        </div>

        <div class="lobby-teams-grid">
          ${renderTeamColumn('blue')}
          ${renderTeamColumn('red')}
        </div>

        <div class="lobby-hero-picker">
          <div class="picker-top-row">
            <div class="picker-head">
              <span>選擇你的出戰英雄（依定位分類 · 附 3D 展示圖）：</span>
            </div>
            <div class="role-filter-bar">
              ${this.renderRoleTabsHtml(this.playerRoleTab, 'data-player-role-tab')}
            </div>
          </div>

          <div class="hero-portrait-grid">
            ${this.renderPortraitCardsHtml(this.playerRoleTab, myHero, 'data-pick-hero', false)}
          </div>

          <div class="picker-detail" style="--hero-accent:${playerHeroCfg.accentColor}">
            <div class="pd-avatar">${this.renderPortraitImg(myHero, 'pd-avatar-img')}</div>
            <div class="pd-info">
              <div class="pd-title">
                <strong>${playerHeroCfg.name}</strong>
                <span>（${playerHeroCfg.role} · HP ${playerHeroCfg.maxHp}）</span>
              </div>
              <div class="pd-skills">
                <span><b>左鍵</b> ${playerHeroCfg.skills.primary.name}</span>｜
                <span><b>右鍵</b> ${playerHeroCfg.skills.secondary.name}</span>｜
                <span><b>Q</b> ${playerHeroCfg.skills.skillQ.name}</span>｜
                <span><b>E</b> ${playerHeroCfg.skills.skillE.name}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="lobby-footer">
          <button type="button" class="pause-secondary-btn" data-action="back">
            ${isOnline ? '離開房間並返回主介面' : '返回主介面'}
          </button>
          ${
            isHost
              ? `<button type="button" class="hero-confirm-btn" data-action="start">
                  ${isOnline ? '全員就緒・開始多人對局' : '鎖定英雄・開始對局'}
                </button>`
              : '<div class="guest-wait-pill">已就緒！等待房主點擊開始對局...</div>'
          }
        </div>
      </div>
      ${aiModalHtml}
    `;

    // 綁定互動事件
    this.rootEl.querySelector('[data-action="copy-code"]')?.addEventListener('click', () => {
      if (!this.onlineRoom) return;
      navigator.clipboard?.writeText(this.onlineRoom.code).catch(() => {});
      this.copyTip = '已複製！';
      this.render();
    });
    this.rootEl.querySelector('[data-action="toggle-public"]')?.addEventListener('click', () => {
      if (!this.onlineRoom || !isHost) return;
      this.onlineHandlers.onSendAction('set_public', { isPublic: !this.onlineRoom.isPublic });
    });
    this.rootEl.querySelector('[data-action="edit-room-name"]')?.addEventListener('click', () => {
      this.editingRoomName = true;
      this.render();
      const input = this.rootEl.querySelector('.room-rename-input') as HTMLInputElement | null;
      input?.focus();
      input?.select();
    });
    this.rootEl.querySelector('[data-action="cancel-room-name"]')?.addEventListener('click', () => {
      this.editingRoomName = false;
      this.render();
    });
    const saveRename = () => {
      const input = this.rootEl.querySelector('.room-rename-input') as HTMLInputElement | null;
      const val = input?.value.trim() || '';
      this.editingRoomName = false;
      if (val && this.onlineRoom) {
        this.onlineHandlers.onSendAction('set_room_name', { name: val });
      } else {
        this.render();
      }
    };
    this.rootEl.querySelector('[data-action="save-room-name"]')?.addEventListener('click', saveRename);
    this.rootEl.querySelector('.room-rename-input')?.addEventListener('keydown', (e) => {
      const ke = e as KeyboardEvent;
      if (ke.key === 'Enter') {
        ke.preventDefault();
        saveRename();
      } else if (ke.key === 'Escape') {
        ke.preventDefault();
        this.editingRoomName = false;
        this.render();
      }
    });
    this.rootEl.querySelectorAll('[data-mode]').forEach((el) => {
      el.addEventListener('click', () => {
        const nextMode = el.getAttribute('data-mode') as GameMode;
        if (this.onlineRoom) this.onlineHandlers.onSendAction('set_mode', { mode: nextMode });
        else {
          this.config.mode = nextMode;
          this.render();
        }
      });
    });
    this.rootEl.querySelectorAll('[data-preset]').forEach((el) => {
      el.addEventListener('click', () => {
        this.applySizePreset(Number(el.getAttribute('data-preset')) as 1 | 3 | 5);
      });
    });
    this.rootEl.querySelectorAll('[data-goal]').forEach((el) => {
      el.addEventListener('click', () => {
        const goal = Number(el.getAttribute('data-goal'));
        if (this.onlineRoom) this.onlineHandlers.onSendAction('set_goal', { goal });
        else {
          this.config.tdmKillGoal = goal;
          this.render();
        }
      });
    });
    this.rootEl.querySelectorAll('[data-time]').forEach((el) => {
      el.addEventListener('click', () => {
        const time = Number(el.getAttribute('data-time'));
        if (this.onlineRoom) this.onlineHandlers.onSendAction('set_time', { time });
        else {
          this.config.tdmTimeLimitSec = time;
          this.render();
        }
      });
    });
    this.rootEl.querySelectorAll('[data-elim-goal]').forEach((el) => {
      el.addEventListener('click', () => {
        const goal = Number(el.getAttribute('data-elim-goal'));
        if (this.onlineRoom) this.onlineHandlers.onSendAction('set_elim_goal', { goal });
        else {
          this.config.elimRoundGoal = goal;
          this.render();
        }
      });
    });
    this.rootEl.querySelectorAll('[data-join-team]').forEach((el) => {
      el.addEventListener('click', () => {
        this.switchPlayerTeam(el.getAttribute('data-join-team') as Team);
      });
    });
    this.rootEl.querySelectorAll('[data-toggle]').forEach((el) => {
      el.addEventListener('click', () => {
        const [team, idx] = el.getAttribute('data-toggle')!.split(':');
        this.toggleSlotKind(team as Team, Number(idx));
      });
    });
    this.rootEl.querySelectorAll('[data-open-ai-picker]').forEach((el) => {
      el.addEventListener('click', () => {
        const [team, idxStr] = el.getAttribute('data-open-ai-picker')!.split(':');
        const slotIndex = Number(idxStr);
        const curSlot = slots.find((s) => s.team === team && s.slotIndex === slotIndex);
        this.aiModalTarget = { team: team as Team, slotIndex };
        this.aiModalRoleTab = curSlot ? HERO_CONFIGS[curSlot.heroId].roleGroup : 'tank';
        this.render();
      });
    });
    this.rootEl.querySelectorAll('[data-player-role-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.playerRoleTab = el.getAttribute('data-player-role-tab') as RoleFilter;
        this.render();
      });
    });
    this.rootEl.querySelectorAll('[data-pick-hero]').forEach((el) => {
      el.addEventListener('click', () => {
        this.setPlayerHero(el.getAttribute('data-pick-hero') as HeroId);
      });
    });

    // AI 彈出選擇器事件
    this.rootEl.querySelector('[data-action="close-ai-modal"]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.aiModalTarget = null;
        this.render();
      }
    });
    this.rootEl.querySelector('[data-action="close-ai-modal-btn"]')?.addEventListener('click', () => {
      this.aiModalTarget = null;
      this.render();
    });
    this.rootEl.querySelectorAll('[data-ai-role-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.aiModalRoleTab = el.getAttribute('data-ai-role-tab') as RoleFilter;
        this.render();
      });
    });
    this.rootEl.querySelectorAll('[data-assign-ai-hero]').forEach((el) => {
      el.addEventListener('click', () => {
        if (!this.aiModalTarget) return;
        const heroId = el.getAttribute('data-assign-ai-hero') as HeroId;
        this.setSlotHero(this.aiModalTarget.team, this.aiModalTarget.slotIndex, heroId);
      });
    });

    this.rootEl.querySelector('[data-action="back"]')!.addEventListener('click', () => {
      this.hide();
      if (this.onlineRoom) {
        this.onlineRoom = null;
        this.onlineHandlers.onLeaveOnlineRoom();
      } else {
        this.onBack();
      }
    });
    const startBtn = this.rootEl.querySelector('[data-action="start"]') as HTMLButtonElement | null;
    startBtn?.addEventListener('click', () => {
      startBtn.blur();
      if (this.onlineRoom) {
        this.onlineHandlers.onStartOnlineMatch();
      } else {
        this.hide();
        this.onStartMatch(this.getConfig());
      }
    });
  }
}

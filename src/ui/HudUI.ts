import * as THREE from 'three';
import { HeroHudSnapshot } from '../entities/Hero';
import { MinionTier } from '../entities/Minion';
import { PayloadStatus } from '../entities/PayloadCart';
import { Tower } from '../entities/Tower';
import { CollisionWorld } from '../game/physics/CollisionWorld';
import { DEFAULT_SETTINGS, formatKeyCodeLabel, GameSettings } from '../game/Settings';
import { CombatTarget, FloatingTextEvent, HeroId, KillFeedEvent } from '../game/types/HeroTypes';
import { GameMode } from '../game/types/MatchConfig';
import { Vec3 } from '../game/types/Team';
import { OnlineVoteState } from '../net/MultiplayerClient';
import { escapeHtml } from '../utils/html';

export interface MatchHudSummary {
  mode: GameMode;
  matchTime: number;
  waveTimer: number;
  minionTier: MinionTier;
  blueKills: number;
  redKills: number;
  tdmKillGoal: number;
  tdmTimeLimitSec: number;
  elimBlueWins?: number;
  elimRedWins?: number;
  elimRound?: number;
  elimRoundGoal?: number;
  elimRoundTime?: number;
  elimRoundTimeLimit?: number;
  blueAlive?: number;
  blueTotal?: number;
  redAlive?: number;
  redTotal?: number;
  elimBannerText?: string;
  elimBannerTimer?: number;
  payloadRound?: 1 | 2;
  payloadAttackerTeam?: 'blue' | 'red';
  payloadProgress?: number;
  payloadStatus?: PayloadStatus;
  payloadAttackersNear?: number;
  payloadCheckpointRatio?: number;
  payloadCheckpointReached?: boolean;
  payloadTimeRemaining?: number;
  payloadOvertimeRemaining?: number;
  payloadRound1Progress?: number;
  payloadBannerText?: string;
  payloadBannerTimer?: number;
  blueTowers: number;
  redTowers: number;
  blueCoreHp: number;
  blueCoreMaxHp: number;
  redCoreHp: number;
  redCoreMaxHp: number;
  playerMinionKills: number;
  playerTowerKills: number;
  towerTargetingPlayer: boolean;
}

export interface HudTelemetry {
  position: Vec3;
  alive: boolean;
  grounded: boolean;
  onHighGround: boolean;
  fps: number;
  pingMs: number | null;
  locked: boolean;
  fallbackMode: boolean;
  hitMarkerActive: boolean;
  critMarkerActive: boolean;
  killMarkerActive: boolean;
}

interface ActiveKillFeedItem {
  el: HTMLDivElement;
  age: number;
  duration: number;
}

interface ActiveFloatingText {
  el: HTMLDivElement;
  worldPos: Vec3;
  age: number;
  duration: number;
}

/**
 * 階段 2 實戰 HUD（職業差異化介面、血條、技能冷卻、彈藥／護盾、木樁頭頂血條與浮動傷害數字）
 */
export class HudUI {
  private readonly root: HTMLElement;
  private readonly hudLayerEl: HTMLDivElement;

  // 暫停遮罩 ＋ 多人投票橫幅 ＋ 系統通知
  private readonly pauseOverlayEl: HTMLDivElement;
  private readonly pauseExitBtnEl: HTMLButtonElement;
  private readonly pauseLeaveRoomBtnEl: HTMLButtonElement;
  private readonly pauseVoteNoteEl: HTMLDivElement;
  private readonly pauseKeysGridEl: HTMLDivElement;
  private readonly pauseSensSliderEl: HTMLInputElement | null;
  private readonly pauseSensValEl: HTMLElement | null;
  private readonly voteBannerEl: HTMLDivElement;
  private readonly systemNoticeEl: HTMLDivElement;
  private systemNoticeTimer = 0;
  private isOnlineMatch = false;
  private settings: GameSettings = { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_SETTINGS.keybinds } };
  // 受擊方向紅色弧線指示器層
  private readonly dmgIndicatorsEl: HTMLDivElement;
  // 左下系統除錯資訊
  private readonly debugEl: HTMLDivElement;
  // 準星與開鏡／命中回饋 ＋ 短時累計總傷害數字
  private readonly crosshairEl: HTMLDivElement;
  private readonly hitMarkerEl: HTMLDivElement;
  private readonly comboDmgEl: HTMLDivElement;
  private readonly comboDmgNumEl: HTMLSpanElement;
  private comboDmgTotal = 0;
  private comboDmgTimer = 0;
  private comboDmgPopTimer = 0;
  private comboDmgHasCrit = false;
  // 坦克專屬立體盾耐久條
  private readonly shieldMeterEl: HTMLDivElement;
  private readonly shieldFillEl: HTMLDivElement;
  private readonly shieldTextEl: HTMLDivElement;
  // 被控制暈眩警告與鷹眼 E 被鎖定警告圖標
  private readonly stunBannerEl: HTMLDivElement;
  private readonly lockedWarnEl: HTMLDivElement;
  // 底部英雄狀態、等級經驗條、血條、彈藥條與四技能冷卻欄
  private readonly heroNameEl: HTMLSpanElement;
  private readonly heroLevelEl: HTMLSpanElement;
  private readonly heroRoleEl: HTMLSpanElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly xpTrackEl: HTMLDivElement;
  private readonly xpFillEl: HTMLDivElement;
  private readonly xpTextEl: HTMLSpanElement;
  private lastKnownXp = 0;
  private lastKnownLevel = 1;
  private xpPulseTimer = 0;
  private readonly ammoBoxEl: HTMLDivElement;
  private readonly ammoTextEl: HTMLSpanElement;
  private readonly ammoFillEl: HTMLDivElement;
  private readonly skillSlots: Array<{
    slotEl: HTMLDivElement;
    keyEl: HTMLSpanElement;
    nameEl: HTMLSpanElement;
    cdOverlayEl: HTMLDivElement;
    cdTextEl: HTMLSpanElement;
    chargesEl: HTMLSpanElement;
  }> = [];
  // 受擊螢幕紅暈 ＋ 低血量漸進危險紅邊框 ＋ E 大招全螢幕開大光暈邊框與大招啟動橫幅 ＋ 擊殺播報與連殺橫幅
  private readonly damageVignetteEl: HTMLDivElement;
  private readonly lowHpVignetteEl: HTMLDivElement;
  private readonly ultAuraEl: HTMLDivElement;
  private readonly ultBannerEl: HTMLDivElement;
  private readonly killBannerEl: HTMLDivElement;
  private readonly killFeedEl: HTMLDivElement;
  private readonly killFeedItems: ActiveKillFeedItem[] = [];
  private killBannerTimer = 0;
  // 頂部 MOBA 對局狀態列（主堡血條、塔數、計時與下波出兵）、回合轉場橫幅與防禦塔仇恨警告
  private readonly matchTopBarEl: HTMLDivElement;
  private readonly roundBannerEl: HTMLDivElement;
  private readonly towerAggroWarnEl: HTMLDivElement;
  // 3D 投影層（浮動傷害字＋世界實體頭頂血條＋鷹眼 E 死眼大紅色鎖定框與全螢幕瞄準濾鏡！）
  private readonly worldOverlayLayer: HTMLDivElement;
  private readonly deadeyeScreenEl: HTMLDivElement;
  private readonly deadeyeScreenSubEl: HTMLDivElement;
  private readonly deadeyeScreenFillEl: HTMLDivElement;
  private readonly deadeyeLocksEl: HTMLDivElement;
  private readonly deadeyeLockNodes = new Map<
    string,
    {
      boxEl: HTMLDivElement;
      scaleWrapEl: HTMLDivElement;
      tagEl: HTMLDivElement;
    }
  >();
  private readonly entityBars = new Map<
    string,
    {
      container: HTMLDivElement;
      nameEl: HTMLDivElement;
      fillEl: HTMLDivElement;
      statusEl: HTMLDivElement;
    }
  >();
  private readonly floatingTexts: ActiveFloatingText[] = [];
  private readonly tempProj = new THREE.Vector3();

  private lastHeroId: HeroId | null = null;

  constructor(
    root: HTMLElement,
    callbacks: {
      onResume: () => void;
      onExitToMenu: () => void;
      onStartExitVote: () => void;
      onCastVote: (agree: boolean) => void;
      onOpenSettings: () => void;
      initialSettings: GameSettings;
      onSensitivityChange: (mult: number) => void;
    }
  ) {
    this.root = root;
    this.settings = {
      ...callbacks.initialSettings,
      keybinds: { ...callbacks.initialSettings.keybinds },
    };

    this.hudLayerEl = document.createElement('div');
    this.hudLayerEl.className = 'hud-match-layer hidden';
    this.root.appendChild(this.hudLayerEl);

    // 1. 3D 投影覆蓋層（放在最底層）
    this.worldOverlayLayer = document.createElement('div');
    this.worldOverlayLayer.className = 'hud-world-layer';
    this.hudLayerEl.appendChild(this.worldOverlayLayer);

    this.deadeyeLocksEl = document.createElement('div');
    this.deadeyeLocksEl.className = 'hud-deadeye-locks';
    this.hudLayerEl.appendChild(this.deadeyeLocksEl);

    this.deadeyeScreenEl = document.createElement('div');
    this.deadeyeScreenEl.className = 'hud-deadeye-screen hidden';
    this.deadeyeScreenEl.innerHTML = `
      <div class="des-corner des-tl"></div>
      <div class="des-corner des-tr"></div>
      <div class="des-corner des-bl"></div>
      <div class="des-corner des-br"></div>
      <div class="des-hud-pill">
        <div class="des-title">🎯 死眼鎖定 DEADEYE</div>
        <div class="des-sub">正在掃描視野內敵方目標...</div>
        <div class="des-bar"><div class="des-bar-fill"></div></div>
      </div>
    `;
    this.deadeyeScreenSubEl = this.deadeyeScreenEl.querySelector('.des-sub')!;
    this.deadeyeScreenFillEl = this.deadeyeScreenEl.querySelector('.des-bar-fill')!;
    this.hudLayerEl.appendChild(this.deadeyeScreenEl);

    // 2. 低血量漸進紅框、受擊瞬間閃紅、受擊方向弧線指示器與 E 大招全螢幕能量邊框／開大橫幅
    this.lowHpVignetteEl = document.createElement('div');
    this.lowHpVignetteEl.className = 'hud-lowhp-vignette';
    this.hudLayerEl.appendChild(this.lowHpVignetteEl);

    this.damageVignetteEl = document.createElement('div');
    this.damageVignetteEl.className = 'hud-damage-vignette';
    this.hudLayerEl.appendChild(this.damageVignetteEl);

    this.dmgIndicatorsEl = document.createElement('div');
    this.dmgIndicatorsEl.className = 'hud-dmg-indicators';
    this.hudLayerEl.appendChild(this.dmgIndicatorsEl);

    this.ultAuraEl = document.createElement('div');
    this.ultAuraEl.className = 'hud-ult-aura';
    this.hudLayerEl.appendChild(this.ultAuraEl);

    this.ultBannerEl = document.createElement('div');
    this.ultBannerEl.className = 'hud-ult-banner hidden';
    this.hudLayerEl.appendChild(this.ultBannerEl);

    // 2a. 擊殺／連殺中央爽感橫幅 ＋ 右上角即時擊殺播報條 (Kill Feed)
    this.killBannerEl = document.createElement('div');
    this.killBannerEl.className = 'hud-kill-banner hidden';
    this.hudLayerEl.appendChild(this.killBannerEl);

    this.killFeedEl = document.createElement('div');
    this.killFeedEl.className = 'hud-kill-feed';
    this.hudLayerEl.appendChild(this.killFeedEl);

    // 2a-2. 多人「結束／投降投票」即時橫幅 ＋ 系統通知條
    this.voteBannerEl = document.createElement('div');
    this.voteBannerEl.className = 'hud-vote-banner hidden';
    this.hudLayerEl.appendChild(this.voteBannerEl);

    this.systemNoticeEl = document.createElement('div');
    this.systemNoticeEl.className = 'hud-sys-notice hidden';
    this.hudLayerEl.appendChild(this.systemNoticeEl);

    // 2b. 頂部中央 MOBA / 團隊戰鬥 / 殲滅模式 對局狀態列 ＋ 回合轉場橫幅
    this.matchTopBarEl = document.createElement('div');
    this.matchTopBarEl.className = 'hud-match-topbar';
    this.hudLayerEl.appendChild(this.matchTopBarEl);

    this.roundBannerEl = document.createElement('div');
    this.roundBannerEl.className = 'hud-round-banner hidden';
    this.hudLayerEl.appendChild(this.roundBannerEl);

    // 2c. 防禦塔仇恨鎖定紅色警告橫幅
    this.towerAggroWarnEl = document.createElement('div');
    this.towerAggroWarnEl.className = 'hud-tower-warn hidden';
    this.towerAggroWarnEl.textContent = '⚠ 警告：敵方防禦塔已鎖定你！請撤出紅圈或等待小兵進塔';
    this.hudLayerEl.appendChild(this.towerAggroWarnEl);

    // 3. 左下即時座標與狀態
    this.debugEl = document.createElement('div');
    this.debugEl.className = 'p1-hud-top-left';
    this.hudLayerEl.appendChild(this.debugEl);

    // 4. 被控制（暈眩／冰凍）提示橫幅 ＋ 鷹眼死眼鎖定紅框瞄準圖標！
    this.stunBannerEl = document.createElement('div');
    this.stunBannerEl.className = 'hud-stun-banner hidden';
    this.hudLayerEl.appendChild(this.stunBannerEl);

    this.lockedWarnEl = document.createElement('div');
    this.lockedWarnEl.className = 'hud-locked-warn hidden';
    this.lockedWarnEl.innerHTML = `
      <div class="lw-icon">🎯</div>
      <div class="lw-text">警告：已被鷹眼「死眼」鎖定！快躲掩體後或擊殺他！</div>
    `;
    this.hudLayerEl.appendChild(this.lockedWarnEl);

    // 5. 全職業第一人稱中央準星
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'hud-crosshair';
    this.crosshairEl.innerHTML = `
      <div class="ch-tick ch-top"></div>
      <div class="ch-tick ch-bottom"></div>
      <div class="ch-tick ch-left"></div>
      <div class="ch-tick ch-right"></div>
      <div class="ch-ring"></div>
      <div class="ch-dot"></div>
      <div class="ch-hitmarker"></div>
    `;
    this.hitMarkerEl = this.crosshairEl.querySelector('.ch-hitmarker')!;
    this.hudLayerEl.appendChild(this.crosshairEl);

    // 5b. 準星右上方「短時間累計總傷害數字」（每次疊加彈跳縮放，傷害越高字體越大、色階越亮！）
    this.comboDmgEl = document.createElement('div');
    this.comboDmgEl.className = 'hud-combo-dmg hidden';
    this.comboDmgEl.innerHTML = `<span class="cdmg-label">DMG</span><span class="cdmg-num">0</span>`;
    this.comboDmgNumEl = this.comboDmgEl.querySelector('.cdmg-num')!;
    this.hudLayerEl.appendChild(this.comboDmgEl);

    // 6. 坦克專屬能量盾耐久條
    this.shieldMeterEl = document.createElement('div');
    this.shieldMeterEl.className = 'hud-shield-meter hidden';
    this.shieldMeterEl.innerHTML = `
      <div class="shield-label">能量盾耐久 <span class="shield-val">800 / 800</span></div>
      <div class="shield-track"><div class="shield-fill"></div></div>
    `;
    this.shieldTextEl = this.shieldMeterEl.querySelector('.shield-val')!;
    this.shieldFillEl = this.shieldMeterEl.querySelector('.shield-fill')!;
    this.hudLayerEl.appendChild(this.shieldMeterEl);

    // 7. 下方核心戰鬥 HUD（等級＋血條＋經驗條＋彈藥＋四技能列）
    const bottomDock = document.createElement('div');
    bottomDock.className = 'hud-bottom-dock';
    bottomDock.innerHTML = `
      <div class="hud-hero-panel">
        <div class="hud-hero-title">
          <div class="hud-name-wrap">
            <span class="hud-level-badge">Lv.1</span>
            <span class="hud-hero-name">鷹眼</span>
          </div>
          <span class="hud-hero-role">射手</span>
        </div>
        <div class="hud-hp-track">
          <div class="hud-hp-fill"></div>
          <span class="hud-hp-text">560 / 560</span>
        </div>
        <div class="hud-xp-row">
          <span class="hud-xp-tag">EXP</span>
          <div class="hud-xp-track"><div class="hud-xp-fill"></div></div>
          <span class="hud-xp-text">0 / 120</span>
        </div>
        <div class="hud-ammo-box">
          <div class="hud-ammo-head">
            <span>光束彈匣</span>
            <span class="hud-ammo-text">15 / 15</span>
          </div>
          <div class="hud-ammo-track"><div class="hud-ammo-fill"></div></div>
        </div>
      </div>
      <div class="hud-skills-deck"></div>
    `;
    this.heroNameEl = bottomDock.querySelector('.hud-hero-name')!;
    this.heroLevelEl = bottomDock.querySelector('.hud-level-badge')!;
    this.heroRoleEl = bottomDock.querySelector('.hud-hero-role')!;
    this.hpFillEl = bottomDock.querySelector('.hud-hp-fill')!;
    this.hpTextEl = bottomDock.querySelector('.hud-hp-text')!;
    this.xpTrackEl = bottomDock.querySelector('.hud-xp-track')!;
    this.xpFillEl = bottomDock.querySelector('.hud-xp-fill')!;
    this.xpTextEl = bottomDock.querySelector('.hud-xp-text')!;
    this.ammoBoxEl = bottomDock.querySelector('.hud-ammo-box')!;
    this.ammoTextEl = bottomDock.querySelector('.hud-ammo-text')!;
    this.ammoFillEl = bottomDock.querySelector('.hud-ammo-fill')!;

    const deck = bottomDock.querySelector('.hud-skills-deck')!;
    for (let i = 0; i < 4; i++) {
      const slotEl = document.createElement('div');
      slotEl.className = 'hud-skill-slot';
      slotEl.innerHTML = `
        <span class="sk-badge"></span>
        <span class="sk-charges hidden"></span>
        <span class="sk-title"></span>
        <div class="sk-cd-overlay"></div>
        <span class="sk-cd-num"></span>
      `;
      deck.appendChild(slotEl);
      this.skillSlots.push({
        slotEl,
        keyEl: slotEl.querySelector('.sk-badge')!,
        nameEl: slotEl.querySelector('.sk-title')!,
        cdOverlayEl: slotEl.querySelector('.sk-cd-overlay')!,
        cdTextEl: slotEl.querySelector('.sk-cd-num')!,
        chargesEl: slotEl.querySelector('.sk-charges')!,
      });
    }
    this.hudLayerEl.appendChild(bottomDock);

    // 9. ESC 暫停遮罩（單機可直接退出；多人模式自動升級為「發起結束對局投票」！）
    this.pauseOverlayEl = document.createElement('div');
    this.pauseOverlayEl.className = 'p1-overlay hidden';
    this.pauseOverlayEl.innerHTML = `
      <div class="p1-card">
        <div class="p1-badge">GAME PAUSED</div>
        <h1>已暫停操作</h1>
        <p>點擊下方按鈕繼續對局，或結束本場對局。</p>
        <div class="pause-actions">
          <button type="button" class="p1-start-btn" data-action="resume">繼續遊戲</button>
          <button type="button" class="pause-settings-btn" data-action="open-settings">⚙ 遊戲設定（自訂按鍵／震動／音量）</button>
          <button type="button" class="pause-exit-btn" data-action="exit-menu">退出至主介面</button>
          <button type="button" class="pause-leave-btn hidden" data-action="force-leave">直接離開房間</button>
        </div>
        <div class="pause-sens-row">
          <label for="hud-sens-slider">滑鼠靈敏度（已開啟零延遲 Raw Input）</label>
          <div class="pause-sens-ctrl">
            <input id="hud-sens-slider" type="range" min="0.3" max="2.5" step="0.05" value="${this.settings.mouseSensitivity.toFixed(2)}" />
            <strong class="pause-sens-val">${this.settings.mouseSensitivity.toFixed(2)}x</strong>
          </div>
        </div>
        <div class="pause-vote-note">提示：單人模式可直接退出；多人連線房間將發起「結束對局投票」。</div>
        <div class="p1-keys-grid"></div>
      </div>
    `;
    this.pauseExitBtnEl = this.pauseOverlayEl.querySelector('[data-action="exit-menu"]')!;
    this.pauseLeaveRoomBtnEl = this.pauseOverlayEl.querySelector('[data-action="force-leave"]')!;
    this.pauseVoteNoteEl = this.pauseOverlayEl.querySelector('.pause-vote-note')!;
    this.pauseKeysGridEl = this.pauseOverlayEl.querySelector('.p1-keys-grid')!;

    this.pauseOverlayEl.addEventListener('click', (e) => {
      // 點擊背景空白處（非按鈕）也能直接一鍵鎖定滑鼠回到戰鬥！
      if (e.target === this.pauseOverlayEl) {
        callbacks.onResume();
      }
    });
    this.pauseOverlayEl.querySelector('[data-action="resume"]')!.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onResume();
    });
    this.pauseOverlayEl.querySelector('[data-action="open-settings"]')!.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onOpenSettings();
    });
    this.pauseExitBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.isOnlineMatch) {
        callbacks.onStartExitVote();
        callbacks.onResume();
      } else {
        callbacks.onExitToMenu();
      }
    });
    this.pauseLeaveRoomBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onExitToMenu();
    });
    this.pauseSensSliderEl = this.pauseOverlayEl.querySelector('#hud-sens-slider') as HTMLInputElement | null;
    this.pauseSensValEl = this.pauseOverlayEl.querySelector('.pause-sens-val') as HTMLElement | null;
    this.pauseSensSliderEl?.addEventListener('input', () => {
      const v = Number(this.pauseSensSliderEl!.value);
      if (this.pauseSensValEl) this.pauseSensValEl.textContent = `${v.toFixed(2)}x`;
      callbacks.onSensitivityChange(v);
    });
    this.renderPauseKeyLegend();

    this.voteBannerEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const act = target.getAttribute('data-vote');
      if (act === 'yes') callbacks.onCastVote(true);
      else if (act === 'no') callbacks.onCastVote(false);
    });

    this.root.appendChild(this.pauseOverlayEl);
  }

  public applySettings(next: GameSettings): void {
    this.settings = {
      ...next,
      keybinds: { ...next.keybinds },
    };
    if (this.pauseSensSliderEl) {
      this.pauseSensSliderEl.value = next.mouseSensitivity.toFixed(2);
    }
    if (this.pauseSensValEl) {
      this.pauseSensValEl.textContent = `${next.mouseSensitivity.toFixed(2)}x`;
    }
    if (this.skillSlots.length >= 4) {
      this.skillSlots[2].keyEl.textContent = formatKeyCodeLabel(next.keybinds.skillQ);
      this.skillSlots[3].keyEl.textContent = formatKeyCodeLabel(next.keybinds.skillE);
    }
    if (!next.damageCounterEnabled) {
      this.comboDmgTotal = 0;
      this.comboDmgTimer = 0;
      this.comboDmgEl.classList.add('hidden');
    }
    if (!next.lowHpVignetteEnabled) {
      this.lowHpVignetteEl.style.opacity = '0';
      this.lowHpVignetteEl.classList.remove('is-critical');
    }
    this.renderPauseKeyLegend();
  }

  private renderPauseKeyLegend(): void {
    const kb = this.settings.keybinds;
    const moveStr = `${formatKeyCodeLabel(kb.moveForward)} ${formatKeyCodeLabel(kb.moveLeft)} ${formatKeyCodeLabel(kb.moveBack)} ${formatKeyCodeLabel(kb.moveRight)}`;
    this.pauseKeysGridEl.innerHTML = `
      <div><kbd>${escapeHtml(moveStr)}</kbd>移動（後退降速）</div>
      <div><kbd>${escapeHtml(formatKeyCodeLabel(kb.jump))}</kbd>跳躍 / 觀戰切換</div>
      <div><kbd>左 / 右鍵</kbd>普攻 / 副手技能</div>
      <div><kbd>${escapeHtml(formatKeyCodeLabel(kb.skillQ))} / ${escapeHtml(formatKeyCodeLabel(kb.skillE))}</kbd>1 技能 / 終極大招</div>
      <div><kbd>${escapeHtml(formatKeyCodeLabel(kb.reload))}</kbd>手動換彈</div>
      <div><kbd>${escapeHtml(formatKeyCodeLabel(kb.scoreboard))}</kbd>完整 6 欄戰績板</div>
      <div><kbd>${escapeHtml(formatKeyCodeLabel(kb.toggleMinimap))}</kbd>開關左上小地圖</div>
    `;
  }

  /**
   * 記錄玩家剛造成的實質傷害，驅動準星右上方「短時間累計總傷害數字」（每次疊加彈跳縮放，傷害越高字體越大！）
   */
  public recordPlayerDamage(amount: number, isCrit = false): void {
    if (!this.settings.damageCounterEnabled || amount <= 0) return;
    if (this.comboDmgTimer <= 0) {
      this.comboDmgTotal = 0;
      this.comboDmgHasCrit = false;
    }
    this.comboDmgTotal += Math.round(amount);
    this.comboDmgTimer = 1.8;
    this.comboDmgPopTimer = 0.16;
    if (isCrit) this.comboDmgHasCrit = true;

    this.comboDmgNumEl.textContent = `${this.comboDmgTotal}${this.comboDmgHasCrit && this.comboDmgTotal >= 150 ? '!' : ''}`;
    this.comboDmgEl.classList.remove('hidden', 'tier-1', 'tier-2', 'tier-3', 'tier-4');
    const tier =
      this.comboDmgTotal >= 450
        ? 'tier-4'
        : this.comboDmgTotal >= 250
          ? 'tier-3'
          : this.comboDmgTotal >= 100
            ? 'tier-2'
            : 'tier-1';
    this.comboDmgEl.classList.add(tier);
  }

  public setOnlineMode(isOnline: boolean): void {
    this.isOnlineMatch = isOnline;
    const titleEl = this.pauseOverlayEl.querySelector('h1');
    const subEl = this.pauseOverlayEl.querySelector('p');
    const resumeBtn = this.pauseOverlayEl.querySelector('[data-action="resume"]');
    if (isOnline) {
      if (titleEl) titleEl.textContent = '點擊鎖定滑鼠準星';
      if (subEl) subEl.textContent = '多人對局正在進行中！點擊下方按鈕或畫面空白處即可鎖定滑鼠開始戰鬥。';
      if (resumeBtn) resumeBtn.textContent = '點擊鎖定滑鼠・進入戰鬥';
      this.pauseExitBtnEl.textContent = '發起結束對局投票';
      this.pauseLeaveRoomBtnEl.classList.remove('hidden');
      this.pauseVoteNoteEl.textContent =
        '多人對局規則：發起投票並獲多數真人玩家同意即可全員返回房間大廳（按 Y 同意 / N 拒絕）。';
    } else {
      if (titleEl) titleEl.textContent = '已暫停操作';
      if (subEl) subEl.textContent = '點擊下方按鈕繼續對局，或結束本場對局。';
      if (resumeBtn) resumeBtn.textContent = '繼續遊戲';
      this.pauseExitBtnEl.textContent = '退出至主介面';
      this.pauseLeaveRoomBtnEl.classList.add('hidden');
      this.pauseVoteNoteEl.textContent =
        '提示：單人模式可直接退出；多人連線房間會自動啟用「發起結束對局投票」。';
    }
  }

  public updateVoteBanner(vote: OnlineVoteState | null, selfId: string | null): void {
    if (!vote) {
      this.voteBannerEl.classList.add('hidden');
      return;
    }
    const remSec = Math.max(0, Math.ceil((vote.expiresAt - Date.now()) / 1000));
    const hasVoted = selfId !== null && (vote.yesIds.includes(selfId) || vote.noIds.includes(selfId));
    this.voteBannerEl.classList.remove('hidden');
    this.voteBannerEl.innerHTML = `
      <div class="vb-title">⚖ ${escapeHtml(vote.initiatorName)} 發起結束對局投票（剩餘 ${remSec}s）</div>
      <div class="vb-count">同意 <strong>${vote.yesIds.length}</strong> / 需 ${vote.neededYes} 票（反對 ${vote.noIds.length}）</div>
      ${
        hasVoted
          ? '<div class="vb-voted">你已投票，等待其他玩家表態...</div>'
          : `<div class="vb-btns">
              <button type="button" class="vb-btn vb-yes" data-vote="yes">✓ 同意結束 (按 Y)</button>
              <button type="button" class="vb-btn vb-no" data-vote="no">✕ 繼續打 (按 N)</button>
            </div>`
      }
    `;
  }

  public showSystemNotice(message: string): void {
    this.systemNoticeEl.textContent = message;
    this.systemNoticeEl.classList.remove('hidden');
    this.systemNoticeTimer = 3.6;
  }

  public setVisible(visible: boolean): void {
    this.hudLayerEl.classList.toggle('hidden', !visible);
    if (!visible) {
      this.setPauseVisible(false);
    }
  }

  public clearWorldBars(): void {
    for (const [, bar] of this.entityBars) {
      bar.container.remove();
    }
    this.entityBars.clear();
    for (const item of this.floatingTexts) {
      item.el.remove();
    }
    this.floatingTexts.length = 0;
    for (const kf of this.killFeedItems) {
      kf.el.remove();
    }
    this.killFeedItems.length = 0;
    this.killBannerTimer = 0;
    this.killBannerEl.classList.add('hidden');
    this.voteBannerEl.classList.add('hidden');
    this.systemNoticeTimer = 0;
    this.systemNoticeEl.classList.add('hidden');
    this.dmgIndicatorsEl.innerHTML = '';
    for (const [, node] of this.deadeyeLockNodes) {
      node.boxEl.remove();
    }
    this.deadeyeLockNodes.clear();
    this.deadeyeScreenEl.classList.add('hidden');
    this.comboDmgTotal = 0;
    this.comboDmgTimer = 0;
    this.comboDmgPopTimer = 0;
    this.comboDmgHasCrit = false;
    this.comboDmgEl.classList.add('hidden');
    this.lowHpVignetteEl.style.opacity = '0';
    this.lowHpVignetteEl.classList.remove('is-critical');
    this.lastKnownXp = 0;
    this.lastKnownLevel = 1;
    this.xpPulseTimer = 0;
    this.lastHeroId = null;
  }

  public pushKillEvents(events: KillFeedEvent[], playerId: string): void {
    const streakLabel = (n: number): string => {
      if (n >= 5) return '👑 PENTA KILL 五殺！';
      if (n === 4) return '💥 QUADRA KILL 四殺！';
      if (n === 3) return '🔥 TRIPLE KILL 三殺！';
      if (n === 2) return '⚡ DOUBLE KILL 雙殺！';
      return '';
    };

    for (const ev of events) {
      // 1. 右上角 Kill Feed 項目
      const el = document.createElement('div');
      const isMyKill = ev.killerId === playerId;
      el.className = `kf-item ${isMyKill ? 'kf-mine' : ''}`;
      const badge = ev.isFirstBlood
        ? '<span class="kf-badge kf-fb">首殺</span>'
        : ev.streakCount >= 2
          ? `<span class="kf-badge kf-streak">${ev.streakCount}連殺</span>`
          : '';
      const kSide = ev.killerTeam === 'blue' ? 'kf-blue' : 'kf-red';
      const vSide = ev.victimTeam === 'blue' ? 'kf-blue' : 'kf-red';
      el.innerHTML = `
        ${badge}
        <span class="${kSide}">${escapeHtml(ev.killerName)}${ev.killerId === playerId ? ' (你)' : ''}</span>
        <span class="kf-arrow">☠</span>
        <span class="${vSide}">${escapeHtml(ev.victimName)}${ev.victimId === playerId ? ' (你)' : ''}</span>
      `;
      this.killFeedEl.appendChild(el);
      this.killFeedItems.push({ el, age: 0, duration: 5.5 });
      while (this.killFeedItems.length > 4) {
        const oldest = this.killFeedItems.shift()!;
        oldest.el.remove();
      }

      // 2. 玩家擊殺或全場首殺／多殺時彈出中央擊殺爽感橫幅！
      if (isMyKill || ev.isFirstBlood || ev.streakCount >= 2) {
        this.killBannerTimer = 2.4;
        const multi = streakLabel(ev.streakCount);
        const headline = ev.isFirstBlood
          ? isMyKill
            ? `🔥 FIRST BLOOD 首殺 · 擊殺 ${ev.victimName}`
            : `🔥 FIRST BLOOD · ${ev.killerName} 拿下一血！`
          : multi
            ? `${multi}${isMyKill ? ` · 擊殺 ${ev.victimName}` : ` (${ev.killerName})`}`
            : `☠ 擊殺 ${ev.victimName}！`;
        this.killBannerEl.textContent = headline;
        this.killBannerEl.classList.toggle('is-mine', isMyKill);
        this.killBannerEl.classList.remove('hidden');
        // 重新觸發彈出動畫
        this.killBannerEl.style.animation = 'none';
        void this.killBannerEl.offsetWidth;
        this.killBannerEl.style.animation = '';
      }
    }
  }

  public setPauseVisible(visible: boolean): void {
    this.pauseOverlayEl.classList.toggle('hidden', !visible);
  }

  public spawnFloatingTexts(events: FloatingTextEvent[]): void {
    for (const ev of events) {
      const el = document.createElement('div');
      el.className = `floating-dmg floating-${ev.kind}`;
      el.textContent = ev.text;
      this.worldOverlayLayer.appendChild(el);
      this.floatingTexts.push({
        el,
        worldPos: { ...ev.position },
        age: 0,
        duration: ev.kind === 'crit' ? 1.15 : 0.9,
      });
    }
  }

  public update(
    dt: number,
    hero: HeroHudSnapshot,
    worldTargets: CombatTarget[],
    matchSummary: MatchHudSummary,
    camera: THREE.PerspectiveCamera,
    world: CollisionWorld,
    telemetry: HudTelemetry
  ): void {
    // 1. 英雄切換時刷新技能名稱與角色專屬 HUD 開關
    if (this.lastHeroId !== hero.heroId) {
      this.lastHeroId = hero.heroId;
      this.heroNameEl.textContent = hero.config.name;
      this.heroRoleEl.textContent = hero.config.roleTag;
      this.heroRoleEl.style.color = hero.config.accentColor;

      const skills = [
        hero.config.skills.primary,
        hero.config.skills.secondary,
        hero.config.skills.skillQ,
        hero.config.skills.skillE,
      ];
      skills.forEach((sk, i) => {
        const keyLabel =
          i === 2
            ? formatKeyCodeLabel(this.settings.keybinds.skillQ)
            : i === 3
              ? formatKeyCodeLabel(this.settings.keybinds.skillE)
              : sk.key;
        this.skillSlots[i].keyEl.textContent = keyLabel;
        this.skillSlots[i].nameEl.textContent = sk.name;
      });

      // 全職業預設皆顯示中央準星：鷹眼為精準四向十字，其餘四職業為極簡中心定位環！
      this.crosshairEl.classList.remove('hidden');
      this.crosshairEl.classList.toggle('mode-shooter', hero.config.usesCrosshair);
      this.crosshairEl.classList.toggle('mode-simple', !hero.config.usesCrosshair);
      this.crosshairEl.style.setProperty('--reticle-color', hero.config.accentColor);

      this.ammoBoxEl.classList.toggle('hidden', !hero.config.usesCrosshair);
      this.shieldMeterEl.classList.toggle('hidden', !hero.config.hasEnergyShield);
    }

    // 2. 血條、臨時護盾、清晰等級經驗條、低血量漸進紅框、受擊閃紅與累計總傷害縮放回饋！
    const hpPct = Math.max(0, Math.min(100, (hero.hp / Math.max(1, hero.maxHp)) * 100));
    this.hpFillEl.style.width = `${hpPct}%`;
    const shieldTxt = hero.tempShieldHp > 0 ? ` +${hero.tempShieldHp}盾` : '';
    const dmgBuffTxt = hero.damageBuffRemaining > 0 ? ' [增傷+35%]' : '';
    this.hpTextEl.textContent = `${hero.hp}${shieldTxt} / ${hero.maxHp}${dmgBuffTxt}`;

    if (hero.level > this.lastKnownLevel || (hero.level === this.lastKnownLevel && hero.xp > this.lastKnownXp)) {
      this.xpPulseTimer = 0.55;
    }
    this.lastKnownLevel = hero.level;
    this.lastKnownXp = hero.xp;
    if (this.xpPulseTimer > 0) {
      this.xpPulseTimer = Math.max(0, this.xpPulseTimer - dt);
    }
    this.xpTrackEl.classList.toggle('xp-pulse', this.xpPulseTimer > 0);
    this.heroLevelEl.textContent = `Lv.${hero.level}`;
    const xpPct = hero.level >= 5 ? 100 : Math.min(100, (hero.xp / Math.max(1, hero.xpToNext)) * 100);
    this.xpFillEl.style.width = `${xpPct}%`;
    this.xpTextEl.textContent =
      hero.level >= 5
        ? 'MAX · 傷害 +48%'
        : `${Math.round(hero.xp)} / ${hero.xpToNext}`;

    // 受擊瞬間閃紅
    this.damageVignetteEl.style.opacity = hero.hitFlashTimer > 0 ? '0.68' : '0';

    // 低血量常駐漸進血紅邊框（血量越低越紅；低於 25% 啟動心跳脈動！）
    if (this.settings.lowHpVignetteEnabled && telemetry.alive) {
      const hpRatio = hero.hp / Math.max(1, hero.maxHp);
      if (hpRatio < 0.55) {
        const severity = Math.min(1, (0.55 - hpRatio) / 0.55);
        const alpha = 0.14 + severity * 0.78;
        this.lowHpVignetteEl.style.opacity = `${alpha.toFixed(2)}`;
        this.lowHpVignetteEl.classList.toggle('is-critical', hpRatio < 0.25);
      } else {
        this.lowHpVignetteEl.style.opacity = '0';
        this.lowHpVignetteEl.classList.remove('is-critical');
      }
    } else {
      this.lowHpVignetteEl.style.opacity = '0';
      this.lowHpVignetteEl.classList.remove('is-critical');
    }

    // 準星右上方短時間累計總傷害數字縮放與淡出
    if (this.comboDmgTimer > 0 && this.settings.damageCounterEnabled) {
      this.comboDmgTimer = Math.max(0, this.comboDmgTimer - dt);
      if (this.comboDmgPopTimer > 0) {
        this.comboDmgPopTimer = Math.max(0, this.comboDmgPopTimer - dt);
      }
      if (this.comboDmgTimer <= 0) {
        this.comboDmgTotal = 0;
        this.comboDmgHasCrit = false;
        this.comboDmgEl.classList.add('hidden');
      } else {
        const baseScale = Math.min(1.62, 0.96 + (this.comboDmgTotal / 520) * 0.66);
        const popBoost = (this.comboDmgPopTimer / 0.16) * 0.34;
        const scale = baseScale + popBoost;
        const fade = this.comboDmgTimer < 0.38 ? this.comboDmgTimer / 0.38 : 1;
        this.comboDmgEl.style.opacity = `${fade.toFixed(2)}`;
        this.comboDmgEl.style.transform = `translate3d(0, ${(-popBoost * 16).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      }
    }

    // 擊殺橫幅、系統通知與右上角 Kill Feed 計時淡出
    if (this.systemNoticeTimer > 0) {
      this.systemNoticeTimer = Math.max(0, this.systemNoticeTimer - dt);
      if (this.systemNoticeTimer <= 0) {
        this.systemNoticeEl.classList.add('hidden');
      }
    }
    if (this.killBannerTimer > 0) {
      this.killBannerTimer = Math.max(0, this.killBannerTimer - dt);
      if (this.killBannerTimer <= 0) {
        this.killBannerEl.classList.add('hidden');
      }
    }
    for (let i = this.killFeedItems.length - 1; i >= 0; i--) {
      const kf = this.killFeedItems[i];
      kf.age += dt;
      if (kf.age >= kf.duration) {
        kf.el.remove();
        this.killFeedItems.splice(i, 1);
      } else if (kf.age > kf.duration - 0.8) {
        kf.el.style.opacity = `${Math.max(0, (kf.duration - kf.age) / 0.8).toFixed(2)}`;
      }
    }

    // E 大招啟動與持續期間的全螢幕視覺震撼回饋
    const ultActive = hero.ultActiveAuraTimer > 0;
    this.ultAuraEl.classList.toggle('active', ultActive);
    this.ultAuraEl.style.setProperty('--ult-color', hero.ultBannerColor);
    const bannerVisible = hero.ultBannerTimer > 0;
    this.ultBannerEl.classList.toggle('hidden', !bannerVisible);
    if (bannerVisible) {
      this.ultBannerEl.style.setProperty('--ult-color', hero.ultBannerColor);
      this.ultBannerEl.textContent = hero.ultBannerName;
    }

    // 2b. 被控制（暈眩／冰凍）、鷹眼死眼鎖定、免控音場、暗黑雷球／蓄力重擊狀態橫幅
    const isFrozen = hero.freezeRemaining > 0;
    const isStunned = hero.stunRemaining > 0;
    const isDeadeye = hero.deadeyeRemaining > 0;
    const isCcImmune = hero.ccImmuneRemaining > 0;
    const isVoltOrb = hero.voltOrbActive;
    const isTitanCharging = hero.titanSlamCharging;
    this.stunBannerEl.classList.toggle(
      'hidden',
      !isStunned && !isFrozen && !isDeadeye && !isCcImmune && !isVoltOrb && !isTitanCharging
    );
    this.stunBannerEl.classList.toggle('is-immune', isCcImmune && !isStunned && !isFrozen && !isDeadeye);
    if (isDeadeye) {
      this.stunBannerEl.textContent = `🎯 死眼鎖定中 (${hero.deadeyeRemaining.toFixed(1)}s) · 已鎖定 ${hero.deadeyeLockCount} 名敵人！`;
    } else if (isFrozen) {
      this.stunBannerEl.textContent = `❄ 已被冰凍 (${hero.freezeRemaining.toFixed(1)}s) ❄`;
    } else if (isStunned) {
      this.stunBannerEl.textContent = `★ 暈眩控制中 (${hero.stunRemaining.toFixed(1)}s) ★`;
    } else if (isVoltOrb) {
      this.stunBannerEl.textContent = '⚡ 暗黑雷球無敵高速移動中！（再按一次 E 或等時間結束引爆暈眩）';
    } else if (isTitanCharging) {
      this.stunBannerEl.textContent = '⛰ 蓄力大地重擊中...即將震飛並暈眩周圍敵人！';
    } else if (isCcImmune) {
      this.stunBannerEl.textContent = `🎵 免疫控制中 (${hero.ccImmuneRemaining.toFixed(1)}s)｜免疫暈眩／冰凍／擊飛！`;
    }

    this.lockedWarnEl.classList.toggle('hidden', hero.lockedByHawkeyeRemaining <= 0 || !telemetry.alive);

    // 2b-2. 鷹眼 E「死眼鎖定」全螢幕西部瞄準濾鏡 ＋ 每個被鎖定敵人身上超大旋轉紅色鎖定框 UI！
    const showDeadeye = hero.deadeyeRemaining > 0 && telemetry.alive;
    this.deadeyeScreenEl.classList.toggle('hidden', !showDeadeye);
    if (showDeadeye) {
      const progress = Math.max(0, Math.min(1, 1 - hero.deadeyeRemaining / 3.0));
      this.deadeyeScreenFillEl.style.width = `${(progress * 100).toFixed(1)}%`;
      this.deadeyeScreenSubEl.textContent =
        hero.deadeyeLockedIds.length > 0
          ? `已鎖定 ${hero.deadeyeLockedIds.length} 名敵人！${hero.deadeyeRemaining.toFixed(1)}s 後自動必殺拔槍`
          : `將視野對準敵人（62m 內自動鎖定）· 剩餘 ${hero.deadeyeRemaining.toFixed(1)}s`;

      const lockSet = new Set(hero.deadeyeLockedIds);
      const ringScale = 1.75 - progress * 0.78;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const seenIds = new Set<string>();

      for (const t of worldTargets) {
        if (!t.alive || !lockSet.has(t.id)) continue;
        this.tempProj.set(t.position.x, t.position.y + 1.32, t.position.z);
        this.tempProj.project(camera);
        if (this.tempProj.z > 1 || this.tempProj.z < -1) continue;

        seenIds.add(t.id);
        let node = this.deadeyeLockNodes.get(t.id);
        if (!node) {
          const boxEl = document.createElement('div');
          boxEl.className = 'de-lock-box';
          boxEl.innerHTML = `
            <div class="de-lock-scale"><div class="de-lock-outer"></div></div>
            <div class="de-lock-inner"></div>
            <div class="de-lock-skull">☠</div>
            <div class="de-lock-tag"></div>
          `;
          this.deadeyeLocksEl.appendChild(boxEl);
          node = {
            boxEl,
            scaleWrapEl: boxEl.querySelector('.de-lock-scale')!,
            tagEl: boxEl.querySelector('.de-lock-tag')!,
          };
          this.deadeyeLockNodes.set(t.id, node);
        }

        const sx = (this.tempProj.x * 0.5 + 0.5) * w;
        const sy = (-this.tempProj.y * 0.5 + 0.5) * h;
        node.boxEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
        node.boxEl.classList.toggle('is-ready', progress >= 0.72);
        node.scaleWrapEl.style.transform = `scale(${ringScale.toFixed(3)})`;
        node.tagEl.textContent = `☠ 鎖定必殺 · ${t.label}`;
      }

      for (const [id, node] of this.deadeyeLockNodes) {
        if (!seenIds.has(id)) {
          node.boxEl.remove();
          this.deadeyeLockNodes.delete(id);
        }
      }
    } else if (this.deadeyeLockNodes.size > 0) {
      for (const [, node] of this.deadeyeLockNodes) {
        node.boxEl.remove();
      }
      this.deadeyeLockNodes.clear();
    }

    // 2c. 受傷方向紅色弧線指示器（圍繞中央準星指出攻擊者方位）
    if (hero.recentDamageSources.length > 0 && telemetry.alive) {
      const yaw = hero.facingYaw;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const arcsHtml = hero.recentDamageSources
        .map((entry) => {
          const dx = entry.sourcePos.x - telemetry.position.x;
          const dz = entry.sourcePos.z - telemetry.position.z;
          const localF = dx * fx + dz * fz;
          const localR = dx * rx + dz * rz;
          const angleDeg = (Math.atan2(localR, localF) * 180) / Math.PI;
          const opacity = Math.max(0, 1 - entry.age / entry.duration);
          return `<div class="hud-dmg-arc" style="transform:translate(-50%,-50%) rotate(${angleDeg.toFixed(1)}deg);opacity:${opacity.toFixed(2)}"></div>`;
        })
        .join('');
      this.dmgIndicatorsEl.innerHTML = arcsHtml;
    } else if (this.dmgIndicatorsEl.childElementCount > 0) {
      this.dmgIndicatorsEl.innerHTML = '';
    }

    // 3. 全職業準星命中／暴擊金叉／擊殺紅叉回饋 + 射手開鏡精準縮緊與彈匣條（死亡觀戰時自動隱藏準星）
    this.crosshairEl.classList.toggle('hidden', !telemetry.alive);
    this.crosshairEl.classList.toggle('active-play', telemetry.locked && telemetry.alive);
    this.crosshairEl.classList.toggle('is-ads', hero.config.usesCrosshair && hero.sniperCharge > 0);
    this.hitMarkerEl.classList.toggle(
      'visible',
      telemetry.hitMarkerActive || telemetry.critMarkerActive || telemetry.killMarkerActive
    );
    this.hitMarkerEl.classList.toggle('is-crit', telemetry.critMarkerActive && !telemetry.killMarkerActive);
    this.hitMarkerEl.classList.toggle('is-kill', telemetry.killMarkerActive);

    if (hero.config.usesCrosshair) {
      if (hero.blazeRocketActive) {
        this.ammoTextEl.textContent = '🚀 重型火箭 1 / 1';
        this.ammoFillEl.style.width = '100%';
        this.ammoFillEl.classList.add('overdrive');
      } else if (hero.overdriveRemaining > 0) {
        this.ammoTextEl.textContent = `∞ 超載 ${hero.overdriveRemaining.toFixed(1)}s`;
        this.ammoFillEl.style.width = '100%';
        this.ammoFillEl.classList.add('overdrive');
      } else if (hero.reloading) {
        this.ammoTextEl.textContent = '換彈中...';
        this.ammoFillEl.style.width = `${Math.round(hero.reloadProgress * 100)}%`;
        this.ammoFillEl.classList.remove('overdrive');
      } else {
        this.ammoTextEl.textContent = `${hero.ammo} / ${hero.maxAmmo}`;
        this.ammoFillEl.style.width = `${(hero.ammo / hero.maxAmmo) * 100}%`;
        this.ammoFillEl.classList.remove('overdrive');
      }
    }

    // 4. 坦克專屬能量盾耐久條
    if (hero.config.hasEnergyShield) {
      const pct = (hero.shieldHp / hero.maxShield) * 100;
      this.shieldFillEl.style.width = `${pct}%`;
      this.shieldMeterEl.classList.toggle('shield-up', hero.shieldActive);
      this.shieldMeterEl.classList.toggle('shield-broken', hero.shieldBrokenTimer > 0);
      if (hero.shieldBrokenTimer > 0) {
        this.shieldTextEl.textContent = `護盾破碎重充中 (${hero.shieldBrokenTimer.toFixed(1)}s)`;
      } else {
        this.shieldTextEl.textContent = `${hero.shieldHp} / ${hero.maxShield}${hero.shieldActive ? ' [展開中]' : ''}`;
      }
    }

    // 5. 四格技能冷卻狀態（含雷鳴 Q 3 層充能徽章、赤焰火箭筒期間鎖定其他技能提示）
    const cds = [
      hero.cooldowns.primary,
      hero.cooldowns.secondary,
      hero.cooldowns.skillQ,
      hero.cooldowns.skillE,
    ];
    const maxCds = [
      hero.maxCooldowns.primary,
      hero.maxCooldowns.secondary,
      hero.maxCooldowns.skillQ,
      hero.maxCooldowns.skillE,
    ];
    const actives = [
      hero.blazeRocketActive,
      hero.shieldActive || hero.sniperCharge > 0,
      hero.stealthRemaining > 0,
      hero.overdriveRemaining > 0 || hero.ultActiveAuraTimer > 0 || hero.blazeRocketActive || hero.voltOrbActive,
    ];
    const locked = [
      hero.voltOrbActive,
      hero.blazeRocketActive || hero.voltOrbActive,
      hero.blazeRocketActive || hero.voltOrbActive,
      false,
    ];

    cds.forEach((cd, idx) => {
      const slot = this.skillSlots[idx];
      const maxCd = Math.max(0.01, maxCds[idx]);
      const isQCharges = idx === 2 && hero.qMaxCharges > 1;
      const onCd = isQCharges ? hero.qCharges === 0 : cd > 0.05;
      slot.slotEl.classList.toggle('on-cd', onCd);
      slot.slotEl.classList.toggle('is-active', actives[idx]);
      slot.slotEl.classList.toggle('is-locked', locked[idx]);

      if (isQCharges) {
        slot.chargesEl.classList.remove('hidden');
        slot.chargesEl.textContent = `${hero.qCharges}`;
        const pct = hero.qCharges < hero.qMaxCharges ? Math.round((1 - hero.qRechargeProgress) * 100) : 0;
        slot.cdOverlayEl.style.height = `${pct}%`;
        slot.cdTextEl.textContent = hero.qCharges === 0 ? `${Math.ceil((1 - hero.qRechargeProgress) * 5)}` : '';
      } else {
        slot.chargesEl.classList.add('hidden');
        slot.cdOverlayEl.style.height = onCd ? `${Math.min(100, (cd / maxCd) * 100)}%` : '0%';
        slot.cdTextEl.textContent = onCd ? (cd >= 1 ? cd.toFixed(0) : cd.toFixed(1)) : '';
      }
    });

    // 6. 左下極簡效能監控（僅保留 FPS 與延遲 Ping，畫面乾淨無干擾！）
    const pingText =
      telemetry.pingMs !== null
        ? (() => {
            const cls =
              telemetry.pingMs < 60 ? 'val-ok' : telemetry.pingMs < 130 ? 'val-warn' : 'val-bad';
            return `<span class="${cls}">${telemetry.pingMs} ms</span>`;
          })()
        : '<span class="val-ok">單機</span>';

    this.debugEl.innerHTML = `
      <div><span class="label">FPS：</span><strong>${telemetry.fps}</strong></div>
      <div><span class="label">延遲：</span>${pingText}</div>
    `;

    // 6b. 頂部對局資訊列（四模式自適應：三路推塔 / 團隊戰鬥 / 單命殲滅 / 兩回合護送推進）
    const activeBannerText =
      matchSummary.mode === 'payload_escort' && (matchSummary.payloadBannerTimer ?? 0) > 0
        ? matchSummary.payloadBannerText ?? ''
        : matchSummary.mode === 'elimination' && (matchSummary.elimBannerTimer ?? 0) > 0
          ? matchSummary.elimBannerText ?? ''
          : '';
    this.roundBannerEl.classList.toggle('hidden', !activeBannerText);
    if (activeBannerText) {
      this.roundBannerEl.textContent = activeBannerText;
    }

    if (matchSummary.mode === 'payload_escort') {
      const pct = Math.round((matchSummary.payloadProgress ?? 0) * 100);
      const cpPct = Math.round((matchSummary.payloadCheckpointRatio ?? 0.48) * 100);
      const r1Pct = Math.round((matchSummary.payloadRound1Progress ?? 0) * 100);
      const round = matchSummary.payloadRound ?? 1;
      const atkName = matchSummary.payloadAttackerTeam === 'red' ? '紅隊護送' : '藍隊護送';
      const atkCls = matchSummary.payloadAttackerTeam === 'red' ? 'pl-red' : 'pl-blue';
      const st = matchSummary.payloadStatus ?? 'idle';
      const near = matchSummary.payloadAttackersNear ?? 0;
      const stText =
        st === 'contested'
          ? '⚔ 爭奪中 CONTESTED'
          : st === 'pushing'
            ? `▶▶ ${near}人推進中`
            : st === 'rollback'
              ? '◀ 運載車倒退中'
              : st === 'arrived'
                ? '🏁 已抵達終點！'
                : '⏸ 等待攻方進圈護送';
      const rem = matchSummary.payloadTimeRemaining ?? 0;
      const ot = matchSummary.payloadOvertimeRemaining ?? 0;
      const clockText =
        rem <= 0 && ot > 0
          ? `<span class="pl-ot">🔥 OVERTIME ${ot.toFixed(1)}s</span>`
          : `${Math.floor(rem / 60)}:${Math.floor(rem % 60).toString().padStart(2, '0')}`;
      const r2GoalMark =
        round === 2 && r1Pct > 0
          ? `<div class="pl-target-tick" style="left:${Math.min(100, r1Pct)}%" title="第1回合目標 ${r1Pct}%"></div>`
          : '';

      this.matchTopBarEl.innerHTML = `
        <div class="pl-topbar-wrap">
          <div class="pl-tb-row">
            <span class="pl-atk-pill ${atkCls}">第 ${round}/2 回合 · ${atkName}</span>
            <span class="pl-clock">${clockText}</span>
            <span class="pl-status-pill st-${st}">${stText}</span>
          </div>
          <div class="pl-track-bar">
            <div class="pl-track-fill ${atkCls}" style="width:${pct}%"></div>
            <div class="pl-cp-tick ${matchSummary.payloadCheckpointReached ? 'reached' : ''}" style="left:${cpPct}%"></div>
            ${r2GoalMark}
            <span class="pl-pct-label">${pct}%${round === 2 ? `（目標超越 ${r1Pct}%）` : matchSummary.payloadCheckpointReached ? ' · 檢查點已鎖定' : ''}</span>
          </div>
        </div>
      `;
    } else if (matchSummary.mode === 'elimination') {
      const remSec = Math.max(
        0,
        (matchSummary.elimRoundTimeLimit ?? 120) - (matchSummary.elimRoundTime ?? 0)
      );
      const rMins = Math.floor(remSec / 60);
      const rSecs = Math.floor(remSec % 60)
        .toString()
        .padStart(2, '0');
      const bAlive = matchSummary.blueAlive ?? 0;
      const bTot = Math.max(1, matchSummary.blueTotal ?? 1);
      const rAlive = matchSummary.redAlive ?? 0;
      const rTot = Math.max(1, matchSummary.redTotal ?? 1);
      const bPct = Math.round((bAlive / bTot) * 100);
      const rPct = Math.round((rAlive / rTot) * 100);
      this.matchTopBarEl.innerHTML = `
        <div class="mt-side mt-blue">
          <span class="mt-towers">藍隊存活 ${bAlive}/${bTot}</span>
          <div class="mt-core-track"><div class="mt-core-fill" style="width:${bPct}%"></div></div>
          <span class="mt-pct">${matchSummary.elimBlueWins ?? 0} 勝</span>
        </div>
        <div class="mt-center">
          <div class="mt-clock">殲滅模式 · 第 ${matchSummary.elimRound ?? 1} 回合 ｜ ${rMins}:${rSecs}</div>
          <div class="mt-wave">單命不復活 · 搶 ${matchSummary.elimRoundGoal ?? 3} 勝 · 全圖 6 處醫療包</div>
        </div>
        <div class="mt-side mt-red">
          <span class="mt-pct">${matchSummary.elimRedWins ?? 0} 勝</span>
          <div class="mt-core-track"><div class="mt-core-fill" style="width:${rPct}%"></div></div>
          <span class="mt-towers">紅隊存活 ${rAlive}/${rTot}</span>
        </div>
      `;
    } else if (matchSummary.mode === 'team_deathmatch') {
      const remSec = Math.max(0, matchSummary.tdmTimeLimitSec - matchSummary.matchTime);
      const rMins = Math.floor(remSec / 60);
      const rSecs = Math.floor(remSec % 60)
        .toString()
        .padStart(2, '0');
      const bluePct = Math.min(100, Math.round((matchSummary.blueKills / Math.max(1, matchSummary.tdmKillGoal)) * 100));
      const redPct = Math.min(100, Math.round((matchSummary.redKills / Math.max(1, matchSummary.tdmKillGoal)) * 100));
      this.matchTopBarEl.innerHTML = `
        <div class="mt-side mt-blue">
          <span class="mt-towers">藍隊</span>
          <div class="mt-core-track"><div class="mt-core-fill" style="width:${bluePct}%"></div></div>
          <span class="mt-pct">${matchSummary.blueKills} / ${matchSummary.tdmKillGoal}</span>
        </div>
        <div class="mt-center">
          <div class="mt-clock">團隊戰鬥 ｜ 剩餘 ${rMins}:${rSecs}</div>
          <div class="mt-wave">目標 ${matchSummary.tdmKillGoal} 擊殺 · 地圖有 4 處定時醫療包</div>
        </div>
        <div class="mt-side mt-red">
          <span class="mt-pct">${matchSummary.redKills} / ${matchSummary.tdmKillGoal}</span>
          <div class="mt-core-track"><div class="mt-core-fill" style="width:${redPct}%"></div></div>
          <span class="mt-towers">紅隊</span>
        </div>
      `;
    } else {
      const mins = Math.floor(matchSummary.matchTime / 60);
      const secs = Math.floor(matchSummary.matchTime % 60)
        .toString()
        .padStart(2, '0');
      const blueCorePct = Math.round((matchSummary.blueCoreHp / Math.max(1, matchSummary.blueCoreMaxHp)) * 100);
      const redCorePct = Math.round((matchSummary.redCoreHp / Math.max(1, matchSummary.redCoreMaxHp)) * 100);
      this.matchTopBarEl.innerHTML = `
        <div class="mt-side mt-blue">
          <span class="mt-towers">藍塔 ${matchSummary.blueTowers}/6</span>
          <div class="mt-core-track"><div class="mt-core-fill" style="width:${blueCorePct}%"></div></div>
          <span class="mt-pct">主堡 ${blueCorePct}%</span>
        </div>
        <div class="mt-center">
          <div class="mt-clock"><span class="mt-blue-k">${matchSummary.blueKills}</span> : <span class="mt-red-k">${matchSummary.redKills}</span> ｜ ${mins}:${secs} · 小兵 Lv.${matchSummary.minionTier}</div>
          <div class="mt-wave">下波兵線 ${Math.ceil(matchSummary.waveTimer)}s · 補兵 ${matchSummary.playerMinionKills}</div>
        </div>
        <div class="mt-side mt-red">
          <span class="mt-pct">主堡 ${redCorePct}%</span>
          <div class="mt-core-track"><div class="mt-core-fill" style="width:${redCorePct}%"></div></div>
          <span class="mt-towers">紅塔 ${matchSummary.redTowers}/6</span>
        </div>
      `;
    }
    this.towerAggroWarnEl.classList.toggle('hidden', !matchSummary.towerTargetingPlayer);

    // 7. 投影更新附近且「未被高牆遮蔽」的小兵、防禦塔、主堡與英雄頭頂血條（絕不穿牆透視！）
    this.updateWorldBars(worldTargets, telemetry.position, camera, world);

    // 8. 更新飄動中的 3D 浮動傷害數字
    this.updateFloatingTexts(dt, camera);
  }

  private updateWorldBars(
    targets: CombatTarget[],
    playerPos: Vec3,
    camera: THREE.PerspectiveCamera,
    world: CollisionWorld
  ): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const activeIds = new Set<string>();
    const camOrigin: Vec3 = {
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
    };

    for (const t of targets) {
      if (!t.alive) continue;

      const dist = Math.hypot(t.position.x - playerPos.x, t.position.z - playerPos.z);
      const maxDist =
        t.targetKind === 'minion'
          ? 34
          : t.targetKind === 'tower' || t.targetKind === 'core'
            ? 56
            : 48;
      if (dist > maxDist) continue;

      // 嚴格檢查視線遮蔽：若目標躲在野區高牆後面，血條與名稱絕不透視穿透牆壁！
      const targetSightPoint: Vec3 = {
        x: t.position.x,
        y:
          t.position.y +
          (t.targetKind === 'tower' || t.targetKind === 'core'
            ? 4.5
            : t.targetKind === 'wall'
              ? t.height + 0.2
              : Math.min(1.6, t.height * 0.75)),
        z: t.position.z,
      };
      if (!world.hasLineOfSight(camOrigin, targetSightPoint)) {
        continue;
      }

      activeIds.add(t.id);
      let bar = this.entityBars.get(t.id);
      if (!bar) {
        const container = document.createElement('div');
        container.className = `dummy-bar team-${t.team} kind-${t.targetKind}`;
        container.innerHTML = `
          <div class="dummy-status"></div>
          <div class="dummy-name"></div>
          <div class="dummy-hp-track"><div class="dummy-hp-fill"></div></div>
        `;
        this.worldOverlayLayer.appendChild(container);
        bar = {
          container,
          nameEl: container.querySelector('.dummy-name')!,
          fillEl: container.querySelector('.dummy-hp-fill')!,
          statusEl: container.querySelector('.dummy-status')!,
        };
        this.entityBars.set(t.id, bar);
      }

      const barHeight =
        t.targetKind === 'tower'
          ? t.height + 1.4
          : t.targetKind === 'core'
            ? t.height + 0.8
            : t.height + 0.45;

      this.tempProj.set(t.position.x, t.position.y + barHeight, t.position.z);
      this.tempProj.project(camera);

      if (this.tempProj.z > 1 || this.tempProj.z < -1) {
        bar.container.style.display = 'none';
        continue;
      }

      const sx = (this.tempProj.x * 0.5 + 0.5) * w;
      const sy = (-this.tempProj.y * 0.5 + 0.5) * h;

      bar.container.style.display = 'block';
      bar.container.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
      let labelText = '';
      if (t.targetKind === 'tower' && t instanceof Tower) {
        const shieldTag = t.isProtected()
          ? ' [外塔保護]'
          : t.isShielded()
            ? ' [護盾中·需小兵進塔]'
            : ' [護盾關閉·可攻塔!]';
        labelText = `${t.label}${shieldTag}`;
      } else if (t.targetKind !== 'minion') {
        labelText = `${t.label} (${t.hp}/${t.maxHp})`;
      }
      bar.nameEl.textContent = labelText;
      bar.fillEl.style.width = `${Math.max(0, (t.hp / t.maxHp) * 100)}%`;

      const badges: string[] = [];
      if (t.stunTimer > 0) badges.push(`暈眩 ${t.stunTimer.toFixed(1)}s`);
      if (t.slowTimer > 0) badges.push('減速');
      bar.statusEl.textContent = badges.join(' · ');
      bar.statusEl.style.display = badges.length > 0 ? 'inline-block' : 'none';
    }

    // 清理已死亡或遠離鏡頭的血條 DOM 節點
    for (const [id, bar] of this.entityBars) {
      if (!activeIds.has(id)) {
        bar.container.remove();
        this.entityBars.delete(id);
      }
    }
  }

  private updateFloatingTexts(dt: number, camera: THREE.PerspectiveCamera): void {
    const w = window.innerWidth;
    const h = window.innerHeight;

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const item = this.floatingTexts[i];
      item.age += dt;
      if (item.age >= item.duration) {
        item.el.remove();
        this.floatingTexts.splice(i, 1);
        continue;
      }

      const progress = item.age / item.duration;
      this.tempProj.set(
        item.worldPos.x,
        item.worldPos.y + progress * 1.45,
        item.worldPos.z
      );
      this.tempProj.project(camera);

      if (this.tempProj.z > 1) {
        item.el.style.opacity = '0';
        continue;
      }

      const sx = (this.tempProj.x * 0.5 + 0.5) * w;
      const sy = (-this.tempProj.y * 0.5 + 0.5) * h;
      const scale = progress < 0.18 ? 0.8 + (progress / 0.18) * 0.35 : 1.15 - progress * 0.2;
      item.el.style.opacity = `${Math.max(0, 1 - Math.pow(progress, 2))}`;
      item.el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
    }
  }
}

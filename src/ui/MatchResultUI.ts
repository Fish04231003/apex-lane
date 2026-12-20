import { Hero } from '../entities/Hero';
import { GameMode } from '../game/types/MatchConfig';
import { Team } from '../game/types/Team';
import { escapeHtml } from '../utils/html';

export interface ScoreboardData {
  mode: GameMode;
  playerTeam: Team;
  tdmKillGoal: number;
  elimRoundGoal?: number;
  elimBlueWins?: number;
  elimRedWins?: number;
  payloadRound?: 1 | 2;
  payloadRound1Progress?: number;
  payloadRound2Progress?: number;
  matchTime: number;
  waveCount: number;
  blueKills: number;
  redKills: number;
  blueTowers: number;
  redTowers: number;
  blueCoreHp: number;
  blueCoreMaxHp: number;
  redCoreHp: number;
  redCoreMaxHp: number;
  playerMinionKills: number;
  playerTowerKills: number;
  playerKills: number;
  playerDeaths: number;
  playerAssists: number;
  playerDamageDealt: number;
  playerDamageTaken: number;
  playerHealingDone: number;
  scoreboardKeyLabel?: string;
  heroes: Hero[];
  playerId: string;
}

export interface DeathOverlayState {
  alive: boolean;
  deathElapsed: number;
  remainingSec: number;
  playerTeam: Team;
  killerName: string | null;
  spectateMode: 'death_pause' | 'killer' | 'teammate' | 'overview';
  spectateName: string | null;
  canSwitch: boolean;
  isSingleLife?: boolean;
}

/**
 * 勝負結算畫面、死亡衝擊停頓＋擊殺者／隊友觀戰提示條、以及含真人暱稱與即時 Ping 的 Tab 戰績板
 */
export class MatchResultUI {
  private readonly deathImpactEl: HTMLDivElement;
  private readonly deathImpactKillerEl: HTMLDivElement;
  private readonly deathImpactSubEl: HTMLDivElement;

  private readonly spectateBannerEl: HTMLDivElement;
  private readonly spectateBadgeEl: HTMLDivElement;
  private readonly spectateTargetEl: HTMLSpanElement;
  private readonly spectateHintEl: HTMLSpanElement;
  private readonly spectateRespawnEl: HTMLSpanElement;
  private readonly scoreboardEl: HTMLDivElement;
  private readonly resultBackdropEl: HTMLDivElement;
  private readonly resultTitleEl: HTMLHeadingElement;
  private readonly resultSubEl: HTMLParagraphElement;
  private readonly resultStatsEl: HTMLDivElement;
  private readonly resultTeamsEl: HTMLDivElement;

  constructor(
    root: HTMLElement,
    callbacks: { onPlayAgain: () => void; onExitToMenu: () => void }
  ) {
    // 1. 死亡瞬間（前 1.6 秒）強烈死亡回饋遮罩，清楚告知陣亡與擊殺者！
    this.deathImpactEl = document.createElement('div');
    this.deathImpactEl.className = 'death-impact-overlay hidden';
    this.deathImpactEl.innerHTML = `
      <div class="death-impact-card">
        <div class="di-skull">☠ YOU DIED</div>
        <div class="di-title">你已陣亡</div>
        <div class="di-killer">遭到敵方擊殺</div>
        <div class="di-sub">正在鎖定擊殺者視角 · <span class="di-sec">4.0</span>s 後復活</div>
      </div>
    `;
    this.deathImpactKillerEl = this.deathImpactEl.querySelector('.di-killer')!;
    this.deathImpactSubEl = this.deathImpactEl.querySelector('.di-sub')!;
    root.appendChild(this.deathImpactEl);

    // 2. 1.6 秒後的非遮擋式擊殺者／隊友觀戰橫幅
    this.spectateBannerEl = document.createElement('div');
    this.spectateBannerEl.className = 'spectate-banner hidden';
    this.spectateBannerEl.innerHTML = `
      <div class="spec-badge">擊殺者視角</div>
      <div class="spec-main">
        <span class="spec-target">正在觀看擊殺者</span>
        <span class="spec-sep">｜</span>
        <span class="spec-respawn">將於 <strong class="death-sec">3.0</strong> 秒後復活</span>
      </div>
      <div class="spec-hint">點擊滑鼠左鍵或按 Space 切換觀戰隊友</div>
    `;
    this.spectateBadgeEl = this.spectateBannerEl.querySelector('.spec-badge')!;
    this.spectateTargetEl = this.spectateBannerEl.querySelector('.spec-target')!;
    this.spectateHintEl = this.spectateBannerEl.querySelector('.spec-hint')!;
    this.spectateRespawnEl = this.spectateBannerEl.querySelector('.spec-respawn')!;
    root.appendChild(this.spectateBannerEl);

    this.scoreboardEl = document.createElement('div');
    this.scoreboardEl.className = 'scoreboard-overlay hidden';
    root.appendChild(this.scoreboardEl);

    this.resultBackdropEl = document.createElement('div');
    this.resultBackdropEl.className = 'result-backdrop hidden';
    this.resultBackdropEl.innerHTML = `
      <div class="result-card result-card-wide">
        <div class="p1-badge">MATCH FINISHED · 全局結算</div>
        <h1 class="result-title">VICTORY</h1>
        <p class="result-sub"></p>
        <div class="result-stats result-stats-strip"></div>
        <div class="result-teams-board"></div>
        <div class="result-actions">
          <button type="button" class="hero-confirm-btn result-replay-btn">再來一局 (Play Again)</button>
          <button type="button" class="pause-secondary-btn result-menu-btn">返回主介面</button>
        </div>
      </div>
    `;
    this.resultTitleEl = this.resultBackdropEl.querySelector('.result-title')!;
    this.resultSubEl = this.resultBackdropEl.querySelector('.result-sub')!;
    this.resultStatsEl = this.resultBackdropEl.querySelector('.result-stats')!;
    this.resultTeamsEl = this.resultBackdropEl.querySelector('.result-teams-board')!;
    this.resultBackdropEl
      .querySelector('.result-replay-btn')!
      .addEventListener('click', () => {
        this.hideResult();
        callbacks.onPlayAgain();
      });
    this.resultBackdropEl
      .querySelector('.result-menu-btn')!
      .addEventListener('click', () => {
        this.hideAll();
        callbacks.onExitToMenu();
      });
    root.appendChild(this.resultBackdropEl);
  }

  public setDeathState(info: DeathOverlayState): void {
    if (info.alive) {
      this.deathImpactEl.classList.add('hidden');
      this.spectateBannerEl.classList.add('hidden');
      return;
    }

    const secText = Math.max(0, info.remainingSec).toFixed(1);
    const teamLabel = info.playerTeam === 'blue' ? '藍方' : '紅方';
    const singleLife = Boolean(info.isSingleLife);

    if (info.spectateMode === 'death_pause') {
      this.deathImpactEl.classList.remove('hidden');
      this.spectateBannerEl.classList.add('hidden');
      this.deathImpactKillerEl.textContent = info.killerName
        ? `遭到「${info.killerName}」擊殺！`
        : '已在戰場陣亡！';
      this.deathImpactSubEl.innerHTML = singleLife
        ? '殲滅單命規則・本回合不復活，即將切入觀戰隊友'
        : `正在鎖定擊殺者視角 · <span class="di-sec">${secText}</span>s 後復活`;
      return;
    }

    this.deathImpactEl.classList.add('hidden');
    this.spectateBannerEl.classList.remove('hidden');
    this.spectateRespawnEl.innerHTML = singleLife
      ? '<strong>殲滅單命規則・本回合不復活</strong>'
      : `將於 <strong class="death-sec">${secText}</strong> 秒後復活`;

    if (info.spectateMode === 'killer') {
      this.spectateBadgeEl.textContent = '🎯 擊殺者視角 (KILLER CAM)';
      this.spectateBadgeEl.classList.add('is-killer');
      this.spectateTargetEl.textContent = `擊殺你的對手：${info.spectateName ?? '敵方單位'}`;
      this.spectateHintEl.textContent = info.canSwitch
        ? '點擊滑鼠左鍵或按 Space 可切換觀看己方隊友'
        : singleLife
          ? '等待本回合勝負結算'
          : `即將在${teamLabel}重生區滿血復活`;
    } else if (info.spectateMode === 'teammate') {
      this.spectateBadgeEl.textContent = '👥 觀戰隊友視角';
      this.spectateBadgeEl.classList.remove('is-killer');
      this.spectateTargetEl.textContent = `正在觀戰：${info.spectateName ?? '己方隊友'}`;
      this.spectateHintEl.textContent = info.canSwitch
        ? '點擊滑鼠左鍵或按 Space 切換下一位隊友'
        : singleLife
          ? '等待本回合勝負結算'
          : `即將在${teamLabel}重生區滿血復活`;
    } else {
      this.spectateBadgeEl.textContent = '俯瞰戰場視角';
      this.spectateBadgeEl.classList.remove('is-killer');
      this.spectateTargetEl.textContent = `你已陣亡（目前無可觀戰目標）`;
      this.spectateHintEl.textContent = singleLife
        ? '等待本回合勝負結算'
        : `即將在${teamLabel}重生區滿血復活`;
    }
  }

  public updateScoreboard(visible: boolean, data: ScoreboardData): void {
    this.scoreboardEl.classList.toggle('hidden', !visible);
    if (!visible) return;

    const mins = Math.floor(data.matchTime / 60);
    const secs = Math.floor(data.matchTime % 60)
      .toString()
      .padStart(2, '0');
    const isTDM = data.mode === 'team_deathmatch';
    const isElim = data.mode === 'elimination';
    const isPayload = data.mode === 'payload_escort';

    const fmtNum = (n: number): string => Math.round(n).toLocaleString('en-US');
    const renderTeamRows = (team: Team) => `
      <div class="sb-col-head">
        <span>英雄 / 玩家</span>
        <span class="sb-c-num">K / D / A</span>
        <span class="sb-c-num">傷害</span>
        <span class="sb-c-num">承傷</span>
        <span class="sb-c-num">回復</span>
        <span class="sb-c-num">Ping</span>
      </div>
      ${data.heroes
        .filter((h) => h.team === team)
        .map((h) => {
          const isMe = h.id === data.playerId;
          const displayName = h.isHuman
            ? `${escapeHtml(h.playerName ?? '玩家')} · ${h.config.name}${isMe ? ' (你)' : ''}`
            : `${h.config.name} (AI)`;
          const pingHtml = h.isHuman
            ? (() => {
                if (h.pingMs === null) return '<span class="sb-ping sb-ping-ok">房主</span>';
                const cls =
                  h.pingMs < 60
                    ? 'sb-ping-ok'
                    : h.pingMs < 130
                      ? 'sb-ping-warn'
                      : 'sb-ping-bad';
                return `<span class="sb-ping ${cls}">${h.pingMs}ms</span>`;
              })()
            : '<span class="sb-ping sb-ping-ai">AI</span>';
          return `
            <div class="sb-hero-row sb-grid-row ${isMe ? 'is-me' : h.isHuman ? 'is-human' : ''}">
              <span class="sb-hero-name"><em class="sb-lv">Lv.${h.level}</em> ${displayName}</span>
              <strong class="sb-c-num sb-kda">${h.kills}/${h.deaths}/${h.assists}</strong>
              <span class="sb-c-num sb-dmg">${fmtNum(h.damageDealt)}</span>
              <span class="sb-c-num sb-tank">${fmtNum(h.damageTaken)}</span>
              <span class="sb-c-num sb-heal">${fmtNum(h.healingDone)}</span>
              <span class="sb-c-num">${pingHtml}</span>
            </div>
          `;
        })
        .join('')}
    `;

    const blueHead = isPayload
      ? `藍隊（第 1 回合推進 ${Math.round((data.payloadRound1Progress ?? 0) * 100)}%）`
      : isElim
        ? `藍隊（回合勝場 ${data.elimBlueWins ?? 0} / ${data.elimRoundGoal ?? 3}）`
        : isTDM
          ? `藍隊（擊殺 ${data.blueKills} / ${data.tdmKillGoal}）`
          : `藍方（塔 ${data.blueTowers}/6 · 主堡 ${data.blueCoreHp}）`;
    const redHead = isPayload
      ? `紅隊（第 2 回合推進 ${Math.round((data.payloadRound2Progress ?? 0) * 100)}%）`
      : isElim
        ? `紅隊（回合勝場 ${data.elimRedWins ?? 0} / ${data.elimRoundGoal ?? 3}）`
        : isTDM
          ? `紅隊（擊殺 ${data.redKills} / ${data.tdmKillGoal}）`
          : `紅方（塔 ${data.redTowers}/6 · 主堡 ${data.redCoreHp}）`;
    const modeLabel = isPayload ? '護送推進模式' : isElim ? '殲滅模式' : isTDM ? '團隊戰鬥' : '三路推塔';

    const keyTag = escapeHtml(data.scoreboardKeyLabel ?? 'Tab');
    this.scoreboardEl.innerHTML = `
      <div class="sb-card sb-card-wide">
        <div class="sb-header">${modeLabel} 完整戰績板（按住 ${keyTag}）｜藍 ${isElim ? (data.elimBlueWins ?? 0) : data.blueKills} : ${isElim ? (data.elimRedWins ?? 0) : data.redKills} 紅 ｜ 時間 ${mins}:${secs}</div>
        <div class="sb-teams">
          <div class="sb-team sb-blue">
            <div class="sb-team-title">${blueHead}</div>
            ${renderTeamRows('blue')}
          </div>
          <div class="sb-team sb-red">
            <div class="sb-team-title">${redHead}</div>
            ${renderTeamRows('red')}
          </div>
        </div>
        <div class="sb-player-row">
          <span>個人統計</span>
          <span>K/D/A：<strong>${data.playerKills} / ${data.playerDeaths} / ${data.playerAssists}</strong></span>
          <span>傷害：<strong class="sb-dmg">${fmtNum(data.playerDamageDealt)}</strong></span>
          <span>承傷：<strong class="sb-tank">${fmtNum(data.playerDamageTaken)}</strong></span>
          <span>回復：<strong class="sb-heal">${fmtNum(data.playerHealingDone)}</strong></span>
          ${
            isPayload
              ? `<span>賽制：<strong>第 ${data.payloadRound ?? 1}/2 回合</strong></span>`
              : isElim
                ? `<span>目標：<strong>搶 ${data.elimRoundGoal ?? 3} 勝</strong></span>`
                : isTDM
                  ? `<span>目標：<strong>${data.tdmKillGoal} 殺</strong></span>`
                  : `<span>補兵/拆塔：<strong>${data.playerMinionKills} / ${data.playerTowerKills}</strong></span>`
          }
        </div>
      </div>
    `;
  }

  public showResult(winner: Team, data: ScoreboardData): void {
    const isWin = winner === data.playerTeam;
    const isTDM = data.mode === 'team_deathmatch';
    const isElim = data.mode === 'elimination';
    const isPayload = data.mode === 'payload_escort';
    const winnerName = winner === 'blue' ? '藍隊' : '紅隊';

    this.resultTitleEl.textContent = isWin ? '勝利 VICTORY' : '失敗 DEFEAT';
    this.resultTitleEl.className = `result-title ${isWin ? 'win' : 'lose'}`;
    if (isPayload) {
      const p1 = Math.round((data.payloadRound1Progress ?? 0) * 100);
      const p2 = Math.round((data.payloadRound2Progress ?? 0) * 100);
      this.resultSubEl.textContent = isWin
        ? `${winnerName}在兩回合互換攻守中勝出（藍隊 ${p1}% vs 紅隊 ${p2}%）！`
        : `${winnerName}在護送推進模式勝出（藍隊 ${p1}% vs 紅隊 ${p2}%）。`;
    } else if (isElim) {
      this.resultSubEl.textContent = isWin
        ? `${winnerName}以回合比分 ${data.elimBlueWins ?? 0} : ${data.elimRedWins ?? 0} 拿下殲滅模式勝利！`
        : `${winnerName}率先達標取得殲滅模式勝利（${data.elimBlueWins ?? 0} : ${data.elimRedWins ?? 0}）。`;
    } else if (isTDM) {
      this.resultSubEl.textContent = isWin
        ? `${winnerName}以 ${data.blueKills} : ${data.redKills} 拿下團隊戰鬥勝利！`
        : `${winnerName}率先達標取得團隊戰鬥勝利（${data.blueKills} : ${data.redKills}）。`;
    } else {
      this.resultSubEl.textContent = isWin
        ? `成功摧毀敵方主堡！${winnerName}推塔獲勝！`
        : `己方主堡已被摧毀，重整陣容再戰一場！`;
    }

    const mins = Math.floor(data.matchTime / 60);
    const secs = Math.floor(data.matchTime % 60)
      .toString()
      .padStart(2, '0');

    const fmtNum = (n: number): string => Math.round(n).toLocaleString('en-US');

    // 計算勝方 MVP 與敗方 SVP（綜合擊殺、助攻、傷害、承傷與治療表現）
    const calcScore = (h: Hero): number =>
      h.kills * 3.0 +
      h.assists * 1.6 +
      h.damageDealt / 260 +
      h.damageTaken / 420 +
      h.healingDone / 220 -
      h.deaths * 0.75;

    const pickTopHero = (team: Team): Hero | null => {
      const list = data.heroes.filter((h) => h.team === team);
      if (list.length === 0) return null;
      return list.reduce((best, cur) => (calcScore(cur) > calcScore(best) ? cur : best), list[0]);
    };

    const mvpHero = pickTopHero(winner);
    const svpHero = pickTopHero(winner === 'blue' ? 'red' : 'blue');

    const maxDmg = Math.max(1, ...data.heroes.map((h) => h.damageDealt));
    const maxTank = Math.max(1, ...data.heroes.map((h) => h.damageTaken));
    const maxHeal = Math.max(1, ...data.heroes.map((h) => h.healingDone));

    const modeHeadlineStat = isPayload
      ? `<div><span>推進比分</span><strong>藍 ${Math.round((data.payloadRound1Progress ?? 0) * 100)}% : 紅 ${Math.round((data.payloadRound2Progress ?? 0) * 100)}%</strong></div>`
      : isElim
        ? `<div><span>回合比分</span><strong>藍 ${data.elimBlueWins ?? 0} : ${data.elimRedWins ?? 0} 紅</strong></div>`
        : isTDM
          ? `<div><span>團隊比分</span><strong>藍 ${data.blueKills} : ${data.redKills} 紅</strong></div>`
          : `<div><span>補兵 / 拆塔</span><strong>${data.playerMinionKills} / ${data.playerTowerKills}</strong></div>`;

    const mvpLabel = mvpHero
      ? `${mvpHero.isHuman ? escapeHtml(mvpHero.playerName ?? '玩家') : mvpHero.config.name} (${mvpHero.kills}/${mvpHero.deaths}/${mvpHero.assists})`
      : '—';

    this.resultStatsEl.innerHTML = `
      <div><span>對局時長</span><strong>${mins}:${secs}</strong></div>
      ${modeHeadlineStat}
      <div><span>👑 全場 MVP</span><strong class="res-mvp-val">${mvpLabel}</strong></div>
      <div><span>你的 K / D / A</span><strong>${data.playerKills} / ${data.playerDeaths} / ${data.playerAssists}</strong></div>
    `;

    const renderResultTeam = (team: Team) => {
      const teamHeroes = data.heroes
        .filter((h) => h.team === team)
        .sort((a, b) => calcScore(b) - calcScore(a));
      const totK = teamHeroes.reduce((s, h) => s + h.kills, 0);
      const totD = teamHeroes.reduce((s, h) => s + h.deaths, 0);
      const totA = teamHeroes.reduce((s, h) => s + h.assists, 0);
      const totDmg = teamHeroes.reduce((s, h) => s + h.damageDealt, 0);
      const totTank = teamHeroes.reduce((s, h) => s + h.damageTaken, 0);
      const totHeal = teamHeroes.reduce((s, h) => s + h.healingDone, 0);
      const isWinnerTeam = team === winner;
      const teamTitle = team === 'blue' ? '藍隊 BLUE TEAM' : '紅隊 RED TEAM';

      return `
        <div class="sb-team ${team === 'blue' ? 'sb-blue' : 'sb-red'} ${isWinnerTeam ? 'res-team-win' : ''}">
          <div class="sb-team-title res-team-head">
            <span>${teamTitle} ${isWinnerTeam ? '<em class="res-win-tag">勝方</em>' : ''}</span>
            <span class="res-team-kda">總擊殺 ${totK}</span>
          </div>
          <div class="sb-col-head res-col-head">
            <span>英雄 / 玩家</span>
            <span class="sb-c-num">K / D / A</span>
            <span class="sb-c-num">傷害</span>
            <span class="sb-c-num">承傷</span>
            <span class="sb-c-num">回復</span>
          </div>
          ${teamHeroes
            .map((h) => {
              const isMe = h.id === data.playerId;
              const isMvp = mvpHero?.id === h.id;
              const isSvp = svpHero?.id === h.id;
              const crown = isMvp
                ? '<span class="res-badge res-badge-mvp">MVP</span>'
                : isSvp
                  ? '<span class="res-badge res-badge-svp">SVP</span>'
                  : '';
              const displayName = h.isHuman
                ? `${escapeHtml(h.playerName ?? '玩家')} · ${h.config.name}${isMe ? ' (你)' : ''}`
                : `${h.config.name} (AI)`;
              return `
                <div class="sb-hero-row res-grid-row ${isMe ? 'is-me' : h.isHuman ? 'is-human' : ''}">
                  <span class="sb-hero-name">${crown}<em class="sb-lv">Lv.${h.level}</em> ${displayName}</span>
                  <strong class="sb-c-num sb-kda">${h.kills}/${h.deaths}/${h.assists}</strong>
                  <span class="sb-c-num sb-dmg ${h.damageDealt >= maxDmg && h.damageDealt > 0 ? 'res-top-stat' : ''}">${fmtNum(h.damageDealt)}</span>
                  <span class="sb-c-num sb-tank ${h.damageTaken >= maxTank && h.damageTaken > 0 ? 'res-top-stat' : ''}">${fmtNum(h.damageTaken)}</span>
                  <span class="sb-c-num sb-heal ${h.healingDone >= maxHeal && h.healingDone > 0 ? 'res-top-stat' : ''}">${fmtNum(h.healingDone)}</span>
                </div>
              `;
            })
            .join('')}
          <div class="res-grid-row res-total-row">
            <span>團隊合計</span>
            <strong class="sb-c-num">${totK}/${totD}/${totA}</strong>
            <span class="sb-c-num sb-dmg">${fmtNum(totDmg)}</span>
            <span class="sb-c-num sb-tank">${fmtNum(totTank)}</span>
            <span class="sb-c-num sb-heal">${fmtNum(totHeal)}</span>
          </div>
        </div>
      `;
    };

    this.resultTeamsEl.innerHTML = `
      <div class="sb-teams res-teams-grid">
        ${renderResultTeam('blue')}
        ${renderResultTeam('red')}
      </div>
    `;

    this.deathImpactEl.classList.add('hidden');
    this.spectateBannerEl.classList.add('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.resultBackdropEl.classList.remove('hidden');
  }

  public hideResult(): void {
    this.resultBackdropEl.classList.add('hidden');
  }

  public hideAll(): void {
    this.deathImpactEl.classList.add('hidden');
    this.spectateBannerEl.classList.add('hidden');
    this.scoreboardEl.classList.add('hidden');
    this.resultBackdropEl.classList.add('hidden');
  }
}

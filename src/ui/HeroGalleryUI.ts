import { SkillSlotKey } from '../engine/HeroShowcaseStage';
import {
  HERO_CONFIGS,
  HERO_ORDER,
  HERO_ROLE_LABELS,
  HeroId,
  HeroRoleGroup,
} from '../game/types/HeroTypes';

type RoleFilter = 'all' | HeroRoleGroup;

/**
 * 英雄圖鑑與即時 3D 技能展示介面
 * - 左側：五大定位分頁篩選＋英雄列表
 * - 中央：透明 3D 舞台視窗（支援滑鼠拖曳 360° 旋轉檢視）＋即時演示字幕
 * - 右側：完整數值表、四項能力條與 4 招技能詳細數值＋「▶ 展示」按鈕
 */
export class HeroGalleryUI {
  private readonly rootEl: HTMLDivElement;
  private visible = false;
  private roleFilter: RoleFilter = 'all';
  private selectedHero: HeroId = 'ironwall';
  private demoStatusText = '點擊右側任一技能的「▶ 展示」即可現場觀看 3D 技能特效！';

  private dragging = false;
  private lastDragX = 0;

  private readonly callbacks: {
    onSelectHero: (heroId: HeroId) => void;
    onPlaySkillDemo: (slot: SkillSlotKey) => string;
    onDragRotate: (deltaX: number) => void;
    onBack: () => void;
    onPickToLobby: (heroId: HeroId) => void;
  };

  constructor(
    container: HTMLElement,
    callbacks: {
      onSelectHero: (heroId: HeroId) => void;
      onPlaySkillDemo: (slot: SkillSlotKey) => string;
      onDragRotate: (deltaX: number) => void;
      onBack: () => void;
      onPickToLobby: (heroId: HeroId) => void;
    }
  ) {
    this.callbacks = callbacks;
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'gallery-overlay hidden';
    container.appendChild(this.rootEl);

    window.addEventListener('pointermove', (e) => {
      if (!this.visible || !this.dragging) return;
      const dx = e.clientX - this.lastDragX;
      this.lastDragX = e.clientX;
      this.callbacks.onDragRotate(dx);
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });
  }

  public show(initialRole: RoleFilter = 'all'): void {
    this.visible = true;
    this.roleFilter = initialRole;
    const filtered = this.getFilteredHeroes();
    if (!filtered.includes(this.selectedHero)) {
      this.selectedHero = filtered[0] ?? 'ironwall';
    }
    this.demoStatusText = '點擊右側任一技能的「▶ 展示」即可現場觀看 3D 技能特效！';
    this.callbacks.onSelectHero(this.selectedHero);
    this.rootEl.classList.remove('hidden');
    this.render();
  }

  public hide(): void {
    this.visible = false;
    this.dragging = false;
    this.rootEl.classList.add('hidden');
  }

  public isVisible(): boolean {
    return this.visible;
  }

  private getFilteredHeroes(): HeroId[] {
    if (this.roleFilter === 'all') return [...HERO_ORDER];
    return HERO_ORDER.filter((id) => HERO_CONFIGS[id].roleGroup === this.roleFilter);
  }

  private renderStatBar(label: string, val: number, color: string): string {
    const pct = Math.min(100, Math.max(10, (val / 5) * 100));
    return `
      <div class="gal-stat-row">
        <span class="gal-stat-label">${label}</span>
        <div class="gal-stat-track">
          <div class="gal-stat-fill" style="width:${pct}%;background:${color}"></div>
        </div>
        <span class="gal-stat-num">${val}/5</span>
      </div>
    `;
  }

  private render(): void {
    const cfg = HERO_CONFIGS[this.selectedHero];
    const filtered = this.getFilteredHeroes();

    const filterTabs: Array<{ key: RoleFilter; label: string }> = [
      { key: 'all', label: `全部 (${HERO_ORDER.length})` },
      { key: 'tank', label: '坦克' },
      { key: 'marksman', label: '射手' },
      { key: 'mage', label: '法師' },
      { key: 'assassin', label: '刺客' },
      { key: 'support', label: '輔助' },
    ];

    const tabsHtml = filterTabs
      .map(
        (t) =>
          `<button type="button" class="gal-filter-btn ${this.roleFilter === t.key ? 'active' : ''}" data-role="${t.key}">${t.label}</button>`
      )
      .join('');

    const listHtml = filtered
      .map((id) => {
        const h = HERO_CONFIGS[id];
        const isSelected = id === this.selectedHero;
        const isNew = HERO_ORDER.indexOf(id) >= 5;
        return `
          <button type="button" class="gal-hero-item ${isSelected ? 'selected' : ''}" style="--hero-accent:${h.accentColor}" data-hero="${id}">
            <div class="gal-hi-top">
              <strong>${h.name}${isNew ? '<em class="lh-new">NEW</em>' : ''}</strong>
              <span class="gal-hi-role">${HERO_ROLE_LABELS[h.roleGroup].split(' ')[0]}</span>
            </div>
            <div class="gal-hi-sub">${h.roleTag} · HP ${h.maxHp}</div>
          </button>
        `;
      })
      .join('');

    const skillEntries: Array<{ slot: SkillSlotKey; meta: typeof cfg.skills.primary }> = [
      { slot: 'primary', meta: cfg.skills.primary },
      { slot: 'secondary', meta: cfg.skills.secondary },
      { slot: 'skillQ', meta: cfg.skills.skillQ },
      { slot: 'skillE', meta: cfg.skills.skillE },
    ];

    const skillsHtml = skillEntries
      .map(
        ({ slot, meta }) => `
          <div class="gal-skill-card" style="--hero-accent:${cfg.accentColor}">
            <div class="gal-sk-head">
              <div class="gal-sk-title-wrap">
                <span class="gal-sk-key">${meta.key}</span>
                <strong>${meta.name}</strong>
                <span class="gal-sk-cd">${meta.cooldown > 0 ? `CD ${meta.cooldown}s` : '常駐 / 按住'}</span>
              </div>
              <button type="button" class="gal-demo-btn" data-demo="${slot}">▶ 展示</button>
            </div>
            <div class="gal-sk-desc">${meta.description}</div>
            <div class="gal-sk-details">${meta.details}</div>
          </div>
        `
      )
      .join('');

    const resourceText = cfg.hasEnergyShield
      ? `能量盾 ${cfg.maxShield ?? 800}${cfg.maxAmmo ? ` · 彈匣 ${cfg.maxAmmo}` : ''}`
      : cfg.maxAmmo
        ? `彈匣 ${cfg.maxAmmo} 發（換彈 ${cfg.reloadDuration ?? 1.2}s）`
        : '無彈藥限制（冷卻制）';

    this.rootEl.innerHTML = `
      <aside class="gal-sidebar">
        <div class="gal-head-box">
          <div class="p1-badge">HERO CODEX · 10 HEROES</div>
          <h2>英雄圖鑑</h2>
        </div>
        <div class="gal-filter-row">${tabsHtml}</div>
        <div class="gal-hero-list">${listHtml}</div>
        <button type="button" class="pause-secondary-btn gal-back-btn" data-action="back">← 返回主介面</button>
      </aside>

      <div class="gal-center-stage" data-drag-zone="true">
        <div class="gal-hero-banner" style="--hero-accent:${cfg.accentColor}">
          <div class="gal-hb-role">${cfg.role} · ${cfg.roleTag}</div>
          <h1 class="gal-hb-name">${cfg.name}</h1>
          <p class="gal-hb-summary">${cfg.summary}</p>
        </div>
        <div class="gal-demo-toast">${this.demoStatusText}</div>
        <div class="gal-drag-hint">按住拖曳此區域可 360° 旋轉角色模型 · 右側點擊「▶ 展示」觀看實機 3D 技能特效</div>
      </div>

      <aside class="gal-detail-panel">
        <div class="gal-stats-box">
          <div class="gal-nums-grid">
            <div><span>生命值 HP</span><strong>${cfg.maxHp}</strong></div>
            <div><span>移動速度</span><strong>${cfg.moveSpeed.toFixed(1)} m/s</strong></div>
            <div><span>武器 / 護盾</span><strong>${resourceText}</strong></div>
            <div><span>有效射程</span><strong>${cfg.rangeLabel}</strong></div>
          </div>
          <div class="gal-bars">
            ${this.renderStatBar('輸出爆發', cfg.stats.offense, '#f97316')}
            ${this.renderStatBar('生存坦度', cfg.stats.defense, '#38bdf8')}
            ${this.renderStatBar('控場輔助', cfg.stats.control, '#a855f7')}
            ${this.renderStatBar('機動位移', cfg.stats.mobility, '#4ade80')}
          </div>
        </div>

        <div class="gal-skills-list">${skillsHtml}</div>

        <button type="button" class="hero-confirm-btn gal-pick-btn" data-action="to-lobby">
          選用「${cfg.name}」進入對戰大廳 →
        </button>
      </aside>
    `;

    // 綁定事件
    this.rootEl.querySelectorAll('[data-role]').forEach((el) => {
      el.addEventListener('click', () => {
        this.roleFilter = el.getAttribute('data-role') as RoleFilter;
        const nextList = this.getFilteredHeroes();
        if (!nextList.includes(this.selectedHero) && nextList.length > 0) {
          this.selectedHero = nextList[0];
          this.callbacks.onSelectHero(this.selectedHero);
          this.demoStatusText = '點擊右側任一技能的「▶ 展示」即可現場觀看 3D 技能特效！';
        }
        this.render();
      });
    });

    this.rootEl.querySelectorAll('[data-hero]').forEach((el) => {
      el.addEventListener('click', () => {
        const nextId = el.getAttribute('data-hero') as HeroId;
        this.selectedHero = nextId;
        this.demoStatusText = '點擊右側任一技能的「▶ 展示」即可現場觀看 3D 技能特效！';
        this.callbacks.onSelectHero(nextId);
        this.render();
      });
    });

    this.rootEl.querySelectorAll('[data-demo]').forEach((el) => {
      el.addEventListener('click', () => {
        const slot = el.getAttribute('data-demo') as SkillSlotKey;
        const status = this.callbacks.onPlaySkillDemo(slot);
        this.demoStatusText = status;
        const toast = this.rootEl.querySelector('.gal-demo-toast');
        if (toast) toast.textContent = status;
      });
    });

    const dragZone = this.rootEl.querySelector('[data-drag-zone]');
    dragZone?.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastDragX = (e as PointerEvent).clientX;
    });

    this.rootEl.querySelector('[data-action="back"]')!.addEventListener('click', () => {
      this.hide();
      this.callbacks.onBack();
    });

    this.rootEl.querySelector('[data-action="to-lobby"]')!.addEventListener('click', () => {
      this.hide();
      this.callbacks.onPickToLobby(this.selectedHero);
    });
  }
}
